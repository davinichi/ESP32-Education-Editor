# SIYEENOVE eArm E1R0000 専用 Firmware Preview 2

Version: `1.0.0-c3.earm.preview.2`。ESP32 Education Editor向け実機検証版。
WROOM-32版、XIAO ESP32C3版、eArm Preview 1、公開EditorおよびInstallerは変更しない。

## Preview 2の変更点

Preview 1では BUZZER:BEEP:1000 に対して BUZZER:BEEP:OK が返ったが、音が鳴らないことが実機で確認された。
GPIO9のブザー制御のみ、LEDCからdigitalWriteによるLOW/HIGH切り替えへ変更した。
[メーカー公式ブザー単体テスト](https://github.com/siyeenove/E1R0000/blob/main/02_Programming_Tutorial/02_Arduino/Example_Codes/buzzer/buzzer.ino) はLOWとHIGHを各2000us保持するため、約250Hzの信号となる。
Preview 2ではこの周期を目標とし、待機処理を入れない。loopの処理負荷によって波形にジッタやパルス欠落が起こり得る。実際の鳴動・波形は未検証。
既存のBUZZER:BEEPとBUZZER:OFFの命令・正常応答を維持し、サーボ、ジョイスティック、ESP-NOW、Serial0の処理は変更していない。バージョン表示のみ更新した。

## Arduino IDE設定

| 項目 | 設定 |
|---|---|
| ボード | ESP32C3 Dev Module |
| esp32 by Espressif Systems | 3.2.1 |
| USB CDC On Boot | Disabled |
| Flash Size | 4MB |
| Port | COM6（現在のポートを確認） |
| Upload Speed | 115200から開始 |
| Serial Monitor | 115200、Newline |
| 追加ライブラリ | 不要（Arduino-ESP32内蔵WiFi/LEDC/ESP-NOW使用） |

FQBN: `esp32:esp32:esp32c3:CDCOnBoot=default`。
フォルダー名と同名の .ino をArduino IDEで開き、先に「検証」を行う。
Erase All Flash Before Sketch Upload は Disabled。コンパイルと書き込みは未実施。

## ハードウェア

メーカー公開 [eArm.ino](https://github.com/siyeenove/E1R0000/blob/main/02_Programming_Tutorial/02_Arduino/Example_Codes/eArm/eArm.ino) と [eArm.cpp](https://github.com/siyeenove/E1R0000/blob/main/02_Programming_Tutorial/02_Arduino/Example_Codes/eArm/src/eArm.cpp) を参照した独立実装。
実機の基板配線および回路図は未照合。

| GPIO | 用途 |
|---:|---|
| 0/1 | 左ジョイスティックX/Y |
| 2/3 | 右ジョイスティックX/Y |
| 4/5/6/7 | サーボA（台座）/B（上腕）/C（前腕）/D（グリッパー） |
| 8 | 右ジョイスティックボタン |
| 9 | ブザー active-low |
| 10 | 左ジョイスティックボタン |
| 20/21 | UART0 RX/TX（CH340接続を想定） |

GPIO2/8/9はストラップ関連。起動時はジョイスティックを操作しない。
サーボ50Hz/14bit、500〜2400us。LEDCは4サーボで最大4チャンネル使用。ブザーGPIO9はdigitalWrite（LOW/HIGH各2000usを目標、約250Hz）で制御し、LEDCを使用しない。
I2Cはサーボ等と競合するため、I2C Scanner/OLED/BME280/INA219等は非対応。
汎用GPIO、既存単一SERVOコマンド、DHT/超音波もこの専用版では非対応。

## 初回検証・注意事項

出荷時フラッシュ4MiBはユーザーにより2回読み取り、SHA-256一致確認済み（復元試験未実施）。別ストレージにも保管し、公開しない。
書き込むと出荷時アプリのジョイスティック・Web操作が置換される。
最初の書き込みとUSB通信試験はサーボ電源またはサーボコネクターを外した状態で行う。電源を切ってから抜き差しする。
アームの自重落下を防ぐよう支持し、指を可動域に入れない。機械的な緊急停止は電源を切る。
起動時はサーボPWM出力なし。ARM:ENABLEでもPWMは開始しない。最初のARM:SETは現在位置を検出できず急に動くことがある。ホーンを外し、サーボ1個ずつ方向・基準角度を確認する。
仮の制限角は安全範囲の保証ではない。機械干渉と実機組立位置を確認して変更する。
2回目以降の角度指令は20ms以上の間隔で1度ずつ更新する（実際の回転速度・位置を測定してはいない）。
ARM:STOPは現在指令角度で保持する。ARM:RELEASE/ARM:DISABLEはPWM解除、保持力喪失・落下に注意。通信断の自動検知は未実装。
DはPWM開始から15秒で解除。再指令ではタイマーを延長しない。温度・過電流・挟み込み検知はない。
出力異常が起きたら停止・支持し、電源を切る。FAULT時は原因解消後にリセットが必要。

## シリアルコマンド

Editorとシリアルモニターの同時接続不可。各行を個別送信する。

| コマンド | 応答・機能 |
|---|---|
| SYS:VERSION | SYS:VERSION:1.0.0-c3.earm.preview.2 |
| SYS:BOARD | SYS:BOARD:ESP32-C3 |
| SYS:BOARD_MODEL | SYS:BOARD_MODEL:SIYEENOVE_EARM_E1R0000 |
| SYS:CAPABILITIES | SYS:CAPABILITIES:ARM4,JOYSTICK,BUZZER,ESPNOW |
| SYS:STATUS | SYS:READY:OK/ERROR、SYS:MAC、SYS:CH（READYはESP-NOW初期化） |
| ARM:STATUS | ENABLED/FAULT、各軸の指令値・目標値・ATTACHED/RELEASED。未指令は-1 |
| ARM:LIMITS | A 80–100、B 110–130、C 50–70、D 85–95（初回仮範囲） |
| JOY:READ | JOY:DATA:LX:LY:RX:RY:LB:RB（0〜4095、押下1） |
| BUZZER:BEEP:100 | 100ms鳴動。20〜1000ms |
| BUZZER:OFF | 停止 |
| ARM:ENABLE | ARM:ENABLE:OK（動作許可のみ） |
| ARM:SET:A,90 | ARM:SET:OK:A:90:90:ATTACHED（ホーンを外した単体で検証） |
| ARM:SET:A,92 | Aの目標を92に変更 |
| ARM:STOP | 全軸の目標変更を停止、保持 |
| ARM:RELEASE:A | AのPWM解除 |
| ARM:RELEASE:ALL | 全軸のPWM解除 |
| ARM:DISABLE | 動作許可解除・全PWM解除 |
| ESPNOW:CHANNEL? | ESPNOW:CHANNEL:1（起動時） |
| ESPNOW:CHANNEL:1 | チャンネル1に設定 |
| ESPNOW:SEND:C3_TEST | ブロードキャスト送信 |
| ESPNOW:SENDTO:AA:BB:CC:DD:EE:FF,C3_TEST | 実際の宛先MACに置換して送信 |

サーボB/C/Dの試験用基準指令値は120/60/90（メーカーeArm.cppを参考）。サーボの指令値はセンサで計測した角度ではない。
ESP-NOWは既存形式に準拠したテキスト送受信のみ。受信文字列をARM命令として実行しない。最大200バイト、超過送信は拒否。暗号化・認証なし、キュー満杯時に通知欠落の可能性あり。

## 確認順序

1. Arduino IDEでコンパイル。
2. サーボを切り離し、書き込みとSYS:VERSION/BOARD/STATUS/ARM:STATUSを確認。
3. サーボを切り離したまま BUZZER:BEEP:1000 を送信し、BUZZER:BEEP:OK と実際の鳴動を確認。BUZZER:OFFでHIGH停止。必要に応じてJOY:READを確認。鳴らない場合はGPIO9の波形・ブザー電源・回路を調査する。ESP-NOWの通信試験は後日でよい。
4. ホーンを外し、単体サーボで許可前の拒否、範囲外拒否、許可・設定・保持・解除を確認。
5. 4軸独立PWM、グリッパー15秒解除、ブザーとの同時動作を安全な条件で確認。
6. WROOM版とのESP-NOW双方向試験、無線受信だけでサーボが動かないこと、再起動時PWM未接続を確認。

## 検証状況・制限

Preview 1とのソース差分を静的照合済み。Preview 2のArduinoコンパイル、バイナリ生成、実機書き込み、鳴動・波形の確認は未実施。Preview 1ではコンパイル、実機起動、CH340通信、ESP-NOW初期化が確認済み。
EditorのARM/JOY/BUZZERブロック、Installer対応は今回未実装。現行Editorの既存サーボブロックでは制御できない。
正式版リリース・mainへのマージは実機検証後に別途判断する。

参照:
- https://github.com/siyeenove/E1R0000
- https://github.com/espressif/arduino-esp32/blob/3.2.1/cores/esp32/esp32-hal-ledc.h
- https://github.com/espressif/arduino-esp32/blob/3.2.1/variants/esp32c3/pins_arduino.h
