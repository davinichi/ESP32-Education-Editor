# XIAO ESP32C3 Firmware — 1.0.0-c3.preview.1

実機確認前の開発用Preview。正式版のWROOM-32ファームウェアとは別スケッチです。
元ソース: main commit 0ce55b027fde805b7c0b3246c82f25324217b872 の Firmware v1.0.0。既存のBME280Checked.hをそのまま同梱しています。

## ビルド・書き込み
- Arduino IDE: ボードマネージャー「esp32 by Espressif Systems」**3.2.0**。
- ボード: XIAO_ESP32C3（FQBN: esp32:esp32:XIAO_ESP32C3:CDCOnBoot=default）。
- USB CDC On Boot: Enabled。USB Type-Cデータケーブル。Flash Size: 4MB。
- 必要ライブラリ: DHT sensor library (Adafruit)、Adafruit Unified Sensor、Adafruit GFX Library、Adafruit SSD1306、Adafruit INA219、Adafruit BusIO。
- このディレクトリ全体を取得し、ディレクトリ名と同名の .ino を開く。スケッチを「検証」してから書き込む。
- 書き込み用BINは未生成。WROOM用InstallerやWROOM用BINをC3に使用しない。

## ピン
命令はD番号ではなく物理GPIO番号。初回Previewでは次の安全寄りの制限を採用。
| XIAO | GPIO | 用途 |
|---|---:|---|
| D1 | 3 | GPIO/PWM/Servo/DHT/HC-SR04 |
| D2 | 4 | 同上 |
| D3 | 5 | 同上 |
| D4 | 6 | I2C SDA専用 |
| D5 | 7 | I2C SCL専用 |
| D6 | 21 | 汎用（起動時UART出力注意） |
| D7 | 20 | 汎用 |
| D10 | 10 | 汎用 |
| D0/D8/D9 | 2/8/9 | 起動ストラップのため初回Previewで予約 |

GPIO18/19（USB）、内部フラッシュ、ヘッダー外GPIOも一般用途で使用不可。
C3 LEDCは6チャンネル。汎用PWM 5kHz/8bit、サーボ50Hz/14bit。周辺機能は別々のGPIOで使用する（全機能間の自動排他は未実装）。3.3Vロジック。HC-SR04のECHOは必ず3.3V以下へ降圧。サーボは適切な別電源と共通GNDを使用。

## シリアルモニターでの初回確認
115200bps、改行あり。Editorとの同時接続は不可。
```text
SYS:STATUS
SYS:VERSION
SYS:BOARD
SYS:BOARD_MODEL
SYS:PINS
GPIO:WRITE:3,HIGH
GPIO:WRITE:3,LOW
PWM:WRITE:3,50
PWM:STOP:3
I2C:SCAN
OLED:INIT
OLED:TEST
BME280:INIT:0x76
BME280:READ
INA219:INIT:0x40
INA219:READ
```
LEDはD1/GPIO3に電流制限抵抗（220〜330Ω程度）を介して接続。
I2Cは3.3V系で配線し、GNDを共通にする。OLED=0x3C、BME280=0x76または0x77、INA219=0x40など。スキャン結果は接続機器の実際のアドレスに依存する。
センサの読み出しは個別の初期化成功後に試す。
```text
DHT:INIT:DHT22,4
DHT:READ
SERVO:ATTACH:5
SERVO:ANGLE:90
SERVO:DETACH
HCSR04:ATTACH:10,20
HCSR04:DISTANCE?
ESPNOW:CHANNEL?
ESPNOW:SEND:C3_TEST
```
ESP-NOWは外部アンテナを接続して、同じチャンネルのWROOM/C3と双方向試験を行う。
未接続、無効GPIO（6/7/18/19など）、PWM→GPIO→PWM、USB再接続、I2C3機器の併用、サーボとPWMの併用も確認する。

## Editorとの関係
現行Editor v1.0はWROOM向けGPIOメニュー。C3用メニュー、機種判定、Installerの別BIN選択は今回変更していない。
SYS:VERSION は 1.0.0-c3.preview.1、SYS:BOARD は ESP32-C3、SYS:BOARD_MODEL は XIAO_ESP32C3。
既存コマンド形式を維持しているが、EditorのGPIO選択と版判定に制限がある。先にArduino IDEで検証する。

## 検証状況
ソース移植と変更箇所の静的照合のみ。Arduino-ESP32によるコンパイル・書き込み・実機動作は未確認。
公式資料: https://wiki.seeedstudio.com/ja/XIAO_ESP32C3_Getting_Started/
https://github.com/espressif/arduino-esp32/blob/3.2.0/variants/XIAO_ESP32C3/pins_arduino.h
https://docs.espressif.com/projects/esp-idf/en/release-v5.4/esp32c3/api-reference/peripherals/gpio.html
https://docs.espressif.com/projects/arduino-esp32/en/latest/api/ledc.html
