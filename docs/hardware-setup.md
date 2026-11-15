# Monstera sensor node

This guide gets the first hardware loop working: a capacitive soil-moisture
probe reads the Monstera's soil, an ESP32 sends the reading over 2.4 GHz Wi-Fi,
and the companion app can store it. The board stays outside the pot and is
powered from the nearby wall outlet through USB.

## Parts

- ESP32 DevKit V1, preferably a 30-pin board with a CP2102 USB interface
- Capacitive analog soil-moisture sensor, 3.3 V compatible
- Breadboard
- Male-to-male jumper wires (a mixed jumper kit is useful)
- Data-capable USB cable and a 5 V USB charger

Do not use a resistive fork-shaped sensor for the installed probe. It corrodes
and its reading drifts as it sits in wet soil.

## Wiring

| Sensor pin | ESP32 |
| --- | --- |
| VCC | 3V3 |
| GND | GND |
| AOUT / SIG | GPIO34 |

GPIO34 is input-only and belongs to ADC1, which remains available while the
ESP32 is using Wi-Fi. Keep the sensor's circuit board above the soil and route
only the probe into the pot. Keep the ESP32, breadboard, USB socket, and cable
away from watering splashes.

## Flashing

1. Install Arduino IDE 2.x and add the Espressif ESP32 board package.
2. Select ESP32 Dev Module and the USB serial port.
3. Open firmware/monstera_node/monstera_node.ino.
4. Copy `secrets.example.h` to `secrets.h`, then enter the 2.4 GHz Wi-Fi name,
   password, and the same device secret stored in Vercel. `secrets.h` is ignored
   by Git; never commit it.
5. Upload with the ESP32 connected by a data-capable USB cable.
6. Open Serial Monitor at 115200 baud. The board should print its IP address,
   an ADC value, and the result of its HTTP POST.

The ingestion endpoint should accept:

~~~
{
  "deviceId": "monstera-01",
  "rawAdc": 2450,
  "uptimeMs": 42000
}
~~~

The device authenticates with an X-Device-Secret request header. The server
validates that secret and assigns the observation time, so the ESP32 does not
need a clock or internet time service.

## Calibration

Do not assume the first raw ADC value is a universal percentage.

1. With the probe in the chosen root-zone position, note a reading while the
   pot is at the point where you would normally water it. This is the personal
   dry reference.
2. Water the Monstera thoroughly and allow excess water to drain.
3. Note the reading once the water has settled through the pot. This is the
   personal wet reference.
4. Repeat the process for two or three watering cycles. Keep the probe in the
   same location.
5. The app maps the raw values between those references and remains cautious
   during this learning period.

Use rawAdc and the two observed references for the plant's actual calibration.

## Troubleshooting

- **ADC stays at 0 or 4095:** check the sensor ground, 3V3 supply, and that the
  signal wire is on GPIO34, not a nearby pin.
- **Wi-Fi never connects:** confirm the SSID is the 2.4 GHz network and that the
  password is correct.
- **POST fails:** check the endpoint URL, server response, and device-secret
  header. The sketch retries three times and logs failures.
- **Reading jumps after moving the probe:** return it to the same depth and
  location; calibration assumes a fixed probe position.

The sketch currently waits for one hour between readings because the first
version has wall power. The later battery version can replace that wait with
timed deep sleep.

## Security note

The sketch uses WiFiClientSecure with certificate verification disabled so a
beginner can get an HTTPS endpoint working without managing a CA certificate.
Before exposing the node to an untrusted network, add root-certificate
verification and rotate the device secret.
