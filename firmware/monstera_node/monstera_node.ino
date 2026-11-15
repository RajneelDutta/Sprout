/*
 * Monstera Plant Companion — first sensor node
 *
 * Board: ESP32 DevKit (WROOM-32)
 * Probe: capacitive analog soil-moisture sensor
 * Signal pin: GPIO34 (ADC1, input-only)
 *
 * This sketch samples once per hour and sends one JSON POST. It is intentionally
 * simple while the plant's wet and dry readings are being learned. It uses
 * mains power for now; replace the final delay with deep sleep when battery
 * operation becomes a goal.
 */

#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include "secrets.h"

namespace config {
constexpr uint8_t soilPin = 34; // ADC1: remains usable while Wi-Fi is active.
constexpr uint32_t sampleIntervalMs = 60UL * 60UL * 1000UL;
constexpr uint32_t wifiTimeoutMs = 20UL * 1000UL;
constexpr uint8_t httpAttempts = 3;
constexpr uint16_t dryAdc = 2800;
constexpr uint16_t wetAdc = 1735;

const char* deviceId = "monstera-01";
const char* ingestEndpoint = "https://sprout-monstera.vercel.app/api/readings";
} // namespace config

bool connectToWifi() {
  if (WiFi.status() == WL_CONNECTED) {
    return true;
  }

  Serial.printf("Connecting to %s", secrets::wifiSsid);
  WiFi.mode(WIFI_STA);
  WiFi.begin(secrets::wifiSsid, secrets::wifiPassword);

  const uint32_t startedAt = millis();
  while (WiFi.status() != WL_CONNECTED &&
         millis() - startedAt < config::wifiTimeoutMs) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Wi-Fi connection failed; will retry next cycle.");
    return false;
  }

  Serial.print("Wi-Fi connected. IP: ");
  Serial.println(WiFi.localIP());
  return true;
}

String readingJson(uint16_t rawAdc) {
  String body = "{";
  body += "\"deviceId\":\"";
  body += config::deviceId;
  body += "\",\"rawAdc\":";
  body += String(rawAdc);
  body += ",\"uptimeMs\":";
  body += String(millis());
  body += "}";
  return body;
}

bool postReading(const String& body) {
  // The endpoint should be HTTPS. setInsecure() keeps this beginner sketch
  // usable before a CA certificate is added; add certificate verification before
  // exposing the device beyond a trusted home network.
  WiFiClientSecure client;
  client.setInsecure();

  for (uint8_t attempt = 1; attempt <= config::httpAttempts; ++attempt) {
    HTTPClient http;
    http.setTimeout(10000);
    if (!http.begin(client, config::ingestEndpoint)) {
      Serial.println("Could not prepare HTTP client.");
      return false;
    }

    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Secret", secrets::deviceSecret);
    const int responseCode = http.POST(body);
    const String response = responseCode > 0 ? http.getString() : String();
    http.end();

    if (responseCode >= 200 && responseCode < 300) {
      Serial.printf("Reading sent (HTTP %d).\n", responseCode);
      return true;
    }

    Serial.printf("POST attempt %u failed (HTTP %d).\n", attempt, responseCode);
    if (response.length() > 0) {
      Serial.println(response);
    }
    if (attempt < config::httpAttempts) {
      delay(1500);
    }
  }
  return false;
}

void setup() {
  Serial.begin(115200);
  delay(500);

  analogReadResolution(12);
#if defined(ADC_11db)
  analogSetPinAttenuation(config::soilPin, ADC_11db);
#else
  analogSetPinAttenuation(config::soilPin, ADC_ATTEN_DB_11);
#endif
  pinMode(config::soilPin, INPUT);

  Serial.println();
  Serial.println("Monstera sensor node starting.");
  connectToWifi();
}

void loop() {
  if (!connectToWifi()) {
    delay(5000);
    return;
  }

  const uint16_t rawAdc = analogRead(config::soilPin);
  const int moisturePercent = constrain(
    map(rawAdc, config::dryAdc, config::wetAdc, 0, 100), 0, 100
  );
  const String body = readingJson(rawAdc);
  Serial.printf("rawAdc=%u moisture=%d%% uptimeMs=%lu\n",
                rawAdc, moisturePercent, millis());

  if (!postReading(body)) {
    Serial.println("Reading not sent; it will not be silently treated as fresh.");
  }

  // Mains-powered first version. For battery mode, replace this with a timed
  // deep-sleep cycle and wake-up configuration.
  delay(config::sampleIntervalMs);
}
