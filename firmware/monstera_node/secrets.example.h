#pragma once

// Copy this file to secrets.h and fill it in locally.
// secrets.h is ignored by Git and must never be committed.
namespace secrets {
constexpr char wifiSsid[] = "YOUR_2_4_GHZ_WIFI_NAME";
constexpr char wifiPassword[] = "YOUR_WIFI_PASSWORD";
constexpr char deviceSecret[] = "MATCH_THE_DEVICE_INGEST_SECRET_IN_VERCEL";
} // namespace secrets
