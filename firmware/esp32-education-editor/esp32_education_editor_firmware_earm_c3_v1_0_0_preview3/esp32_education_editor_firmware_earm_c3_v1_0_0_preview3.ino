/*
 * ESP32 Education Editor - SIYEENOVE eArm E1R0000 Preview 3
 * Target: ESP32C3 Dev Module, Arduino-ESP32 3.2.1, CH340 / UART0
 * Hardware reference: https://github.com/siyeenove/E1R0000
 * Independent sketch; no changes to WROOM-32 or XIAO firmware.
 */
#include <Arduino.h>
#include <esp_arduino_version.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>

#if !defined(CONFIG_IDF_TARGET_ESP32C3) || !defined(ARDUINO_ESP32C3_DEV)
#error "Select ESP32C3 Dev Module (SIYEENOVE eArm)."
#endif
#if ESP_ARDUINO_VERSION_MAJOR != 3 || ESP_ARDUINO_VERSION_MINOR != 2 || ESP_ARDUINO_VERSION_PATCH != 1
#error "This preview targets Arduino-ESP32 core 3.2.1."
#endif
#if defined(ARDUINO_USB_CDC_ON_BOOT) && ARDUINO_USB_CDC_ON_BOOT
#error "Disable USB CDC On Boot for CH340 / UART0."
#endif

static constexpr char VERSION[] = "1.0.0-c3.earm.preview.3";
static constexpr uint8_t SERVO_PINS[] = {4, 5, 6, 7};
static constexpr uint8_t JOY_PINS[] = {0, 1, 2, 3};
static constexpr uint8_t LEFT_BUTTON = 10, RIGHT_BUTTON = 8, BUZZER_PIN = 9;
static constexpr uint8_t UART_RX = 20, UART_TX = 21;
static constexpr int AXES = 4;
// 実機校正結果に基づく教員・開発者用の暫定試験範囲。
// A/B/Cは実測上下限から各5度内側、Dは実測0～100度を採用。
// 個別軸の指令範囲であり、組み合わせた姿勢の安全性は未検証。
static constexpr int MIN_ANGLE[] = {5, 35, 5, 0};
static constexpr int MAX_ANGLE[] = {175, 155, 175, 100};
static constexpr int NOMINAL[] = {90, 120, 60, 90};
static constexpr uint32_t SERVO_HZ = 50;
static constexpr uint8_t SERVO_BITS = 14;
static constexpr uint32_t STEP_MS = 20, CLAW_MAX_ON_MS = 15000;
static constexpr size_t MAX_MESSAGE = 200, MAX_LINE = 256;
static bool enabled = false, fault = false;
static bool attached[AXES] = {};
static int commanded[AXES] = {-1,-1,-1,-1};
static int target[AXES] = {-1,-1,-1,-1};
static uint32_t lastStep[AXES] = {};
static uint32_t clawStart = 0, clawRetry = 0;
// メーカーの単体ブザーテストと同じく、LOW/HIGHを各2000us出力する。
// 約250Hz。loop側で処理するため、実際の周期にはジッタが生じる。
static constexpr uint32_t BUZZER_HALF_PERIOD_US = 2000;
static bool buzzerActive = false;
static bool buzzerLow = false;
static uint32_t buzzerStartedUs = 0;
static uint32_t buzzerDurationUs = 0;
static bool radioReady = false;
static uint8_t radioChannel = 1;
static const uint8_t broadcastMac[] = {255,255,255,255,255,255};
static char lineBuffer[MAX_LINE + 1];
static size_t lineLen = 0;
static bool lineOverflow = false;

// Wi-Fiタスクは有界キューへ通知するだけ。サーボ・UARTはloop側で処理。
struct RadioEvent {
  uint8_t kind;  // 0:RX 1:TX OK 2:TX FAIL
  char text[MAX_MESSAGE + 1];
};
static QueueHandle_t radioEvents = nullptr;

static bool parseUInt(const String &s, int maxValue, int &out) {
  if (!s.length() || s.length() > 5) return false;
  int value = 0;
  for (size_t i = 0; i < s.length(); ++i) {
    if (s[i] < '0' || s[i] > '9') return false;
    value = value * 10 + (s[i] - '0');
    if (value > maxValue) return false;
  }
  out = value;
  return true;
}
static int axisIndex(const String &s) {
  if (s.length() != 1 || s[0] < 'A' || s[0] > 'D') return -1;
  return s[0] - 'A';
}
static char axisName(int i) { return char('A' + i); }
static void armError(const char *reason) {
  Serial0.print("ARM:ERROR:"); Serial0.println(reason);
}
static void printAxis(const char *prefix, int i) {
  Serial0.printf("%s:%c:%d:%d:%s\n", prefix, axisName(i),
      commanded[i], target[i], attached[i] ? "ATTACHED" : "RELEASED");
}
static uint32_t servoDuty(int angle) {
  // 公式サンプルと同じ500～2400usを使用。実測角度ではない。
  uint32_t us = 500 + (1900UL * uint32_t(angle) + 90) / 180;
  return (us * ((1UL << SERVO_BITS) - 1) + 10000UL) / 20000UL;
}
static void latchFault(const char *reason) {
  fault = true;
  enabled = false;
  for (int i = 0; i < AXES; ++i) target[i] = commanded[i];
  armError(reason);
}
static bool releaseAxis(int i) {
  if (attached[i] && !ledcDetach(SERVO_PINS[i])) {
    latchFault("DETACH_FAILED");
    return false;
  }
  pinMode(SERVO_PINS[i], OUTPUT);
  digitalWrite(SERVO_PINS[i], LOW);
  attached[i] = false;
  commanded[i] = target[i] = -1;
  return true;
}
static bool releaseAll() {
  bool ok = true;
  for (int i = 0; i < AXES; ++i) if (!releaseAxis(i)) ok = false;
  return ok;
}
static void setAxis(int i, int angle) {
  if (fault) { armError("FAULT_RESET_REQUIRED"); return; }
  if (!enabled) { armError("NOT_ENABLED"); return; }
  if (angle < MIN_ANGLE[i] || angle > MAX_ANGLE[i]) {
    armError("PREVIEW_RANGE"); return;
  }
  if (!attached[i]) {
    // 初回指令は物理位置が不明。ホーンを外した単体で校正する。
    if (!ledcAttach(SERVO_PINS[i], SERVO_HZ, SERVO_BITS)) {
      armError("ATTACH_FAILED"); return;
    }
    attached[i] = true;
    if (!ledcWrite(SERVO_PINS[i], servoDuty(angle))) {
      latchFault("WRITE_FAILED");
      releaseAxis(i);
      return;
    }
    commanded[i] = target[i] = angle;
    lastStep[i] = millis();
    if (i == 3) clawStart = clawRetry = millis();
  } else {
    target[i] = angle;
  }
  printAxis("ARM:SET:OK", i);
}
static void serviceArm(uint32_t now) {
  for (int i = 0; i < AXES; ++i) {
    if (!attached[i]) continue;
    // グリッパーの連続PWMを15秒に制限。角度再指令では延長しない。
    if (i == 3 && uint32_t(now - clawStart) >= CLAW_MAX_ON_MS) {
      if (uint32_t(now - clawRetry) >= 1000) {
        clawRetry = now;
        if (releaseAxis(i)) Serial0.println("ARM:CLAW:TIMEOUT_RELEASE");
      }
      continue;
    }
    if (fault || !enabled || commanded[i] < 0 || commanded[i] == target[i]) continue;
    if (uint32_t(now - lastStep[i]) < STEP_MS) continue;
    lastStep[i] = now;
    int next = commanded[i] + (target[i] > commanded[i] ? 1 : -1);
    if (!ledcWrite(SERVO_PINS[i], servoDuty(next))) {
      latchFault("WRITE_FAILED");
      continue;
    }
    commanded[i] = next;
  }
}
static void processArm(const String &cmd) {
  if (cmd == "ARM:ENABLE") {
    if (fault) { armError("FAULT_RESET_REQUIRED"); return; }
    enabled = true; Serial0.println("ARM:ENABLE:OK");
  } else if (cmd == "ARM:DISABLE") {
    enabled = false;
    for (int i = 0; i < AXES; ++i) target[i] = commanded[i];
    if (releaseAll()) Serial0.println("ARM:DISABLE:OK");
  } else if (cmd == "ARM:STOP") {
    // 現在の指令値で保持。電源遮断・非常停止ではない。
    for (int i = 0; i < AXES; ++i) target[i] = commanded[i];
    Serial0.println("ARM:STOP:OK");
  } else if (cmd == "ARM:STATUS") {
    Serial0.println(enabled ? "ARM:ENABLED:1" : "ARM:ENABLED:0");
    Serial0.println(fault ? "ARM:FAULT:1" : "ARM:FAULT:0");
    for (int i = 0; i < AXES; ++i) printAxis("ARM:STATUS", i);
  } else if (cmd == "ARM:LIMITS") {
    for (int i = 0; i < AXES; ++i)
      Serial0.printf("ARM:LIMITS:%c:%d:%d:%d\n", axisName(i), MIN_ANGLE[i], MAX_ANGLE[i], NOMINAL[i]);
  } else if (cmd.startsWith("ARM:RELEASE:")) {
    String arg = cmd.substring(12);
    if (arg == "ALL") {
      if (releaseAll()) Serial0.println("ARM:RELEASE:OK:ALL");
      return;
    }
    int i = axisIndex(arg);
    if (i < 0) { armError("INVALID_AXIS"); return; }
    if (releaseAxis(i)) Serial0.printf("ARM:RELEASE:OK:%c\n", axisName(i));
  } else if (cmd.startsWith("ARM:SET:")) {
    String args = cmd.substring(8);
    int comma = args.indexOf(',');
    if (comma != 1) { armError("FORMAT"); return; }
    int i = axisIndex(args.substring(0, comma)), angle = -1;
    if (i < 0) { armError("INVALID_AXIS"); return; }
    if (!parseUInt(args.substring(comma + 1), 180, angle)) {
      armError("ANGLE_RANGE"); return;
    }
    setAxis(i, angle);
  } else {
    armError("UNKNOWN");
  }
}
static int joystickValue(uint8_t pin) {
  uint32_t sum = 0;
  for (int n = 0; n < 8; ++n) sum += analogRead(pin);
  return int((sum + 4) / 8);
}
static void printJoystick() {
  // 入力値のみ返す。自動的にサーボへ転送しない。
  int lx = joystickValue(JOY_PINS[0]), ly = joystickValue(JOY_PINS[1]);
  int rx = joystickValue(JOY_PINS[2]), ry = joystickValue(JOY_PINS[3]);
  Serial0.printf("JOY:DATA:%d:%d:%d:%d:%d:%d\n", lx, ly, rx, ry,
                 digitalRead(LEFT_BUTTON) == LOW ? 1 : 0,
                 digitalRead(RIGHT_BUTTON) == LOW ? 1 : 0);
}
static void stopBuzzer() {
  buzzerActive = false;
  buzzerLow = false;
  digitalWrite(BUZZER_PIN, HIGH);  // active-low: HIGHで停止
}
static void serviceBuzzer() {
  if (!buzzerActive) return;
  // micros()のオーバーフローにも対応する符号なし差分。
  const uint32_t elapsed = uint32_t(micros() - buzzerStartedUs);
  if (elapsed >= buzzerDurationUs) {
    stopBuzzer();
    return;
  }
  // 2msごとにLOW/HIGHを切り替える。待機処理は入れない。
  // loopが遅れたときは現在の位相に追従し、遅れたパルスを連続出力しない。
  const bool low = ((elapsed / BUZZER_HALF_PERIOD_US) & 1U) == 0;
  if (low != buzzerLow) {
    digitalWrite(BUZZER_PIN, low ? LOW : HIGH);
    buzzerLow = low;
  }
}
static void processBuzzer(const String &cmd) {
  if (cmd == "BUZZER:OFF") {
    stopBuzzer();
    Serial0.println("BUZZER:OFF:OK");
    return;
  }
  if (!cmd.startsWith("BUZZER:BEEP:")) {
    Serial0.println("BUZZER:ERROR:UNKNOWN"); return;
  }
  int ms = 0;
  if (!parseUInt(cmd.substring(12), 1000, ms) || ms < 20) {
    Serial0.println("BUZZER:ERROR:RANGE"); return;
  }
  // 鳴動中の再指令は、いったん停止して新しい時間で開始。
  stopBuzzer();
  buzzerDurationUs = uint32_t(ms) * 1000UL;
  buzzerStartedUs = micros();
  buzzerLow = true;
  digitalWrite(BUZZER_PIN, LOW);
  buzzerActive = true;
  Serial0.println("BUZZER:BEEP:OK");
}
static void onSent(const uint8_t *, esp_now_send_status_t status) {
  RadioEvent e{};
  e.kind = status == ESP_NOW_SEND_SUCCESS ? 1 : 2;
  if (radioEvents) xQueueSend(radioEvents, &e, 0);
}
static void onReceived(const esp_now_recv_info_t *, const uint8_t *data, int len) {
  if (!radioEvents || !data || len <= 0) return;
  RadioEvent e{};
  size_t n = size_t(len);
  if (n > MAX_MESSAGE) n = MAX_MESSAGE;
  for (size_t i = 0; i < n; ++i) {
    uint8_t c = data[i];
    e.text[i] = c < 32 || c == 127 ? ' ' : char(c);
  }
  e.text[n] = '\0';
  xQueueSend(radioEvents, &e, 0);
}
static bool ensurePeer(const uint8_t *mac) {
  if (esp_now_is_peer_exist(mac)) return true;
  esp_now_peer_info_t peer{};
  memcpy(peer.peer_addr, mac, 6);
  peer.channel = 0;
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = false;
  return esp_now_add_peer(&peer) == ESP_OK;
}
static bool initRadio() {
  radioEvents = xQueueCreate(12, sizeof(RadioEvent));
  if (!radioEvents || !WiFi.mode(WIFI_STA)) return false;
  delay(300);
  if (esp_wifi_set_channel(radioChannel, WIFI_SECOND_CHAN_NONE) != ESP_OK) return false;
  if (esp_now_init() != ESP_OK) return false;
  if (esp_now_register_send_cb(onSent) != ESP_OK ||
      esp_now_register_recv_cb(onReceived) != ESP_OK ||
      !ensurePeer(broadcastMac)) {
    esp_now_deinit();
    return false;
  }
  return true;
}
static int hexDigit(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  return -1;
}
static bool parseMac(String s, uint8_t *mac) {
  s.trim();
  if (!s.length()) { memcpy(mac, broadcastMac, 6); return true; }
  if (s.length() != 17) return false;
  for (int i = 0; i < 6; ++i) {
    int a = hexDigit(s[i*3]), b = hexDigit(s[i*3+1]);
    if (a < 0 || b < 0 || (i < 5 && s[i*3+2] != ':')) return false;
    mac[i] = uint8_t(a*16+b);
  }
  return true;
}
static void sendText(const String &address, String message) {
  uint8_t mac[6];
  if (!parseMac(address, mac)) {
    Serial0.println("ESPNOW:TX:ERROR:INVALID_MAC"); return;
  }
  if (!message.length() || message.length() > MAX_MESSAGE) {
    Serial0.println("ESPNOW:TX:ERROR:LENGTH"); return;
  }
  message.replace("\r", " "); message.replace("\n", " ");
  if (!ensurePeer(mac)) { Serial0.println("ESPNOW:TX:ERROR:ADD_PEER"); return; }
  esp_err_t result = esp_now_send(mac, reinterpret_cast<const uint8_t *>(message.c_str()), message.length());
  if (result != ESP_OK) Serial0.printf("ESPNOW:TX:ERROR:%d\n", int(result));
}
static void processRadio(const String &cmd) {
  if (!radioReady) { Serial0.println("ESPNOW:ERROR:NOT_READY"); return; }
  if (cmd == "ESPNOW:CHANNEL?") {
    uint8_t primary = 0; wifi_second_chan_t secondary = WIFI_SECOND_CHAN_NONE;
    esp_err_t result = esp_wifi_get_channel(&primary, &secondary);
    if (result == ESP_OK) Serial0.printf("ESPNOW:CHANNEL:%u\n", unsigned(primary));
    else Serial0.printf("ESPNOW:CHANNEL:ERROR:%d\n", int(result));
  } else if (cmd.startsWith("ESPNOW:CHANNEL:")) {
    int n = 0;
    if (!parseUInt(cmd.substring(15), 13, n) || n < 1) {
      Serial0.println("ESPNOW:CHANNEL:ERROR:RANGE"); return;
    }
    esp_err_t result = esp_wifi_set_channel(uint8_t(n), WIFI_SECOND_CHAN_NONE);
    if (result == ESP_OK) { radioChannel = uint8_t(n); Serial0.printf("ESPNOW:CHANNEL:OK:%u\n", unsigned(radioChannel)); }
    else Serial0.printf("ESPNOW:CHANNEL:ERROR:%d\n", int(result));
  } else if (cmd.startsWith("ESPNOW:SENDTO:")) {
    String payload = cmd.substring(14);
    int comma = payload.indexOf(',');
    if (comma < 0) { Serial0.println("ESPNOW:TX:ERROR:FORMAT"); return; }
    sendText(payload.substring(0, comma), payload.substring(comma+1));
  } else if (cmd.startsWith("ESPNOW:SEND:")) {
    sendText("", cmd.substring(12));
  } else {
    Serial0.println("ESPNOW:ERROR:UNKNOWN");
  }
}
static void printStatus() {
  Serial0.println(radioReady ? "SYS:READY:OK" : "SYS:READY:ERROR");
  Serial0.print("SYS:MAC:"); Serial0.println(WiFi.macAddress());
  uint8_t primary = 0; wifi_second_chan_t secondary = WIFI_SECOND_CHAN_NONE;
  if (esp_wifi_get_channel(&primary, &secondary) == ESP_OK)
    Serial0.printf("SYS:CH:%u\n", unsigned(primary));
  else Serial0.println("SYS:CH:?");
}
static void processCommand(String cmd) {
  cmd.trim();
  if (!cmd.length()) return;
  if (cmd == "SYS:STATUS") printStatus();
  else if (cmd == "SYS:VERSION") { Serial0.print("SYS:VERSION:"); Serial0.println(VERSION); }
  else if (cmd == "SYS:BOARD") Serial0.println("SYS:BOARD:ESP32-C3");
  else if (cmd == "SYS:BOARD_MODEL") Serial0.println("SYS:BOARD_MODEL:SIYEENOVE_EARM_E1R0000");
  else if (cmd == "SYS:CAPABILITIES") Serial0.println("SYS:CAPABILITIES:ARM4,JOYSTICK,BUZZER,ESPNOW");
  else if (cmd.startsWith("ARM:")) processArm(cmd);
  else if (cmd == "JOY:READ") printJoystick();
  else if (cmd.startsWith("BUZZER:")) processBuzzer(cmd);
  else if (cmd.startsWith("ESPNOW:")) processRadio(cmd);
  else { Serial0.print("SYS:UNKNOWN:"); Serial0.println(cmd); }
}
static void serviceSerial() {
  // 有界の入力処理。改行で1命令、CRLFにも対応。
  for (int n = 0; n < 128 && Serial0.available(); ++n) {
    int v = Serial0.read();
    if (v < 0) break;
    char c = char(v);
    if (c == '\n') {
      if (lineOverflow) Serial0.println("SYS:ERROR:LINE");
      else { lineBuffer[lineLen] = '\0'; processCommand(String(lineBuffer)); }
      lineLen = 0; lineOverflow = false;
    } else if (!lineOverflow) {
      if ((uint8_t(c) < 32 && c != '\r') || lineLen >= MAX_LINE) lineOverflow = true;
      else lineBuffer[lineLen++] = c;
    }
  }
}
void setup() {
  Serial0.begin(115200, SERIAL_8N1, UART_RX, UART_TX);
  for (int i = 0; i < AXES; ++i) {
    pinMode(SERVO_PINS[i], OUTPUT);
    digitalWrite(SERVO_PINS[i], LOW);  // PWM未接続、起動時の角度指令なし
  }
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, HIGH);
  pinMode(LEFT_BUTTON, INPUT_PULLUP);
  pinMode(RIGHT_BUTTON, INPUT_PULLUP);
  analogReadResolution(12);
  Serial0.println("SYS:START");
  radioReady = initRadio();
  printStatus();
}
void loop() {
  serviceSerial();
  uint32_t now = millis();
  serviceArm(now);
  serviceBuzzer();
  RadioEvent e{};
  if (radioEvents && xQueueReceive(radioEvents, &e, 0) == pdTRUE) {
    // ESP-NOWはテキスト通知のみ。受信したARM命令を実行しない。
    if (e.kind == 0) { Serial0.print("ESPNOW:RX:"); Serial0.println(e.text); }
    else Serial0.println(e.kind == 1 ? "ESPNOW:TX:OK" : "ESPNOW:TX:FAIL");
  }
  delay(1);
}
