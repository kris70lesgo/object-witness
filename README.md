# Object Witness

Play a room mystery with a browser and a one-inch OLED. Use the browser controls to tune in and question three witnesses. Read their replies on the OLED and write down clues on the browser's evidence board. Compare the pair that breaks an alibi, then read the four-digit call sign from the OLED to unlock your final accusation.

## Demo

[Watch the one-minute demo](output/video/object-witness-demo.mp4) · [Read the voiceover script](output/speech/voiceover.txt)

## Run the game

```sh
npm ci
npm run dev -- --port 3030
```

Open http://localhost:3030 on the computer. For a phone on the same network, use the computer's local IP and port 3030. The two archived cases use bundled OpenUI Lang files and run without a model key. To create cases from room photos, set `OPENAI_API_KEY` in a local `.env.local`. Selecting a photo sends it to the configured OpenAI model. The key stays on the computer.

## Connect the OLED

Use an ESP32-C3 with native USB and a 128×64 I²C SSD1306 or SH1106 OLED. The default wiring is SDA GPIO 4, SCL GPIO 5, and SSD1306 at address 0x3C. For other wiring, use **Hardware settings**. When the website says **OLED live**, click **Tune first signal**, then **Listen to witness**. Read the witness statement and press the question button in the browser to get the clue. The website tracks captures and keeps your typed notes.

With PlatformIO installed, build and flash the ESP32-C3:

```sh
pio run -d firmware
pio run -d firmware -t upload --upload-port /dev/cu.usbmodem1101
```

The app detects a single Espressif USB serial device automatically. Set `ESP32_PORT` when using a different interface or more than one board. Visit `/api/display` to check that the firmware is responding over USB.

## How OpenUI is used

The model returns an OpenUI Lang program containing a `CaseFile` and three `Witness` components. The official OpenUI Lang parser checks the program against the component library. The components define the transmissions, question controls, evidence pair, and solution. The ESP32 draws the active screen and signal meter on the OLED. The sample case uses the same parser and display path.

See [the Wildcard demo script](SUBMISSION.md) for a one-minute walkthrough.
