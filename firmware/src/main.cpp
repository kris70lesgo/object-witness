#include <Arduino.h>
#include <ArduinoJson.h>
#include <U8g2lib.h>
#include <Wire.h>
#include <memory>

namespace {
constexpr size_t maxCommand = 1024;
constexpr int columns = 21;
constexpr int rows = 7;
char command[maxCommand];
size_t commandLength = 0;
bool overflow = false;
int configuredSda = -1;
int configuredScl = -1;
int configuredAddress = -1;
String configuredDriver;
std::unique_ptr<U8G2> display;
constexpr uint8_t bootPin = 9;
uint32_t taps = 0;
uint32_t holds = 0;
bool buttonPressed = false;
bool lastReading = false;
uint32_t readingChangedAt = 0;
uint32_t pressedAt = 0;

bool displayResponds() {
  if (!display) return false;
  Wire.beginTransmission(configuredAddress);
  if (Wire.endTransmission() == 0) return true;
  display.reset();
  return false;
}

void reply(const char* id, const char* message) {
  JsonDocument result;
  result["id"] = id;
  result["status"] = message;
  result["taps"] = taps;
  result["holds"] = holds;
  result["displayReady"] = static_cast<bool>(display);
  serializeJson(result, Serial);
  Serial.println();
}

bool validPin(int pin) {
  // GPIO12–17 are reserved for flash. GPIO18/19 carry USB.
  return ((pin >= 0 && pin <= 11) && pin != bootPin) || pin == 20 || pin == 21;
}

void readButton() {
  const bool reading = digitalRead(bootPin) == LOW;
  const uint32_t now = millis();
  if (reading != lastReading) {
    lastReading = reading;
    readingChangedAt = now;
  }
  if (reading == buttonPressed || now - readingChangedAt < 25) return;
  buttonPressed = reading;
  if (buttonPressed) pressedAt = now;
  else if (now - pressedAt >= 650) holds++;
  else taps++;
}

void drawSignal(int strength) {
  // A filled meter makes signal strength readable without small numbers.
  display->drawFrame(1, 39, 126, 13);
  for (int index = 0; index < 10; index++) {
    const int x = 4 + index * 12;
    if (index < strength) display->drawBox(x, 42, 10, 7);
    else display->drawHLine(x, 48, 10);
  }
}

const char* configureDisplay(int sda, int scl, int address, const char* driver) {
  if (!validPin(sda) || !validPin(scl) || sda == scl ||
      (address != 0x3c && address != 0x3d)) {
    return "Invalid OLED wiring configuration";
  }
  const bool isSsd = strcmp(driver, "ssd1306") == 0;
  if (!isSsd && strcmp(driver, "sh1106") != 0) return "Unsupported OLED driver";
  if (display && sda == configuredSda && scl == configuredScl &&
      address == configuredAddress && configuredDriver == driver && displayResponds()) {
    return nullptr;
  }

  display.reset();
  Wire.end();
  if (!Wire.begin(sda, scl, 100000)) return "Could not start I2C";
  Wire.beginTransmission(address);
  if (Wire.endTransmission() != 0) return "No OLED answered at that I2C address";

  if (isSsd) display.reset(new U8G2_SSD1306_128X64_NONAME_F_HW_I2C(U8G2_R0, U8X8_PIN_NONE, scl, sda));
  else display.reset(new U8G2_SH1106_128X64_NONAME_F_HW_I2C(U8G2_R0, U8X8_PIN_NONE, scl, sda));

  display->setI2CAddress(address << 1);
  display->begin();
  display->setFont(u8g2_font_6x10_tf);
  configuredSda = sda;
  configuredScl = scl;
  configuredAddress = address;
  configuredDriver = driver;
  return nullptr;
}

void handleCommand() {
  JsonDocument request;
  if (deserializeJson(request, command, commandLength)) return;
  const char* id = request["id"] | "";
  if (strcmp(request["type"] | "", "ping") == 0) {
    displayResponds();
    reply(id, "ready");
    return;
  }

  JsonArrayConst lines = request["lines"].as<JsonArrayConst>();
  if (strcmp(request["type"] | "", "draw") != 0 || lines.isNull() || lines.size() > rows) {
    reply(id, "Invalid frame");
    return;
  }
  for (JsonVariantConst row : lines) {
    const char* line = row.as<const char*>();
    if (!line || strlen(line) > columns) {
      reply(id, "Invalid text row");
      return;
    }
  }

  const char* error = configureDisplay(request["sda"] | -1, request["scl"] | -1,
                                       request["address"] | 0, request["driver"] | "");
  if (error) {
    reply(id, error);
    return;
  }

  display->clearBuffer();
  int baseline = 9;
  for (JsonVariantConst row : lines) {
    const char* line = row.as<const char*>();
    if (baseline == 63 && strncmp(line, "CALL SIGN ", 10) == 0) {
      display->drawBox(0, 54, 128, 10);
      display->setDrawColor(0);
      display->drawStr(2, 62, line);
      display->setDrawColor(1);
    } else {
      display->drawStr(1, baseline, line);
    }
    baseline += 9;
  }
  const int signal = request["signal"] | -1;
  if (signal >= 0 && signal <= 10) drawSignal(signal);
  display->sendBuffer();
  reply(id, "drawn");
}
}

void setup() {
  Serial.begin(115200);
  pinMode(bootPin, INPUT_PULLUP);
}

void loop() {
  readButton();
  while (Serial.available()) {
    const char byte = static_cast<char>(Serial.read());
    if (byte == '\n') {
      if (!overflow && commandLength) handleCommand();
      commandLength = 0;
      overflow = false;
    } else if (byte != '\r' && !overflow) {
      if (commandLength < maxCommand) command[commandLength++] = byte;
      else overflow = true;
    }
  }
}
