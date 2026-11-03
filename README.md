# Sprout

A phone-friendly pixel companion for one real Monstera. The interface works as a polished demo now and is ready for the ESP32 ingestion endpoint when the hardware and hosted accounts are set up.

## Try it locally

```sh
python3 -m http.server 4173
```

Open http://localhost:4173. The app begins in demo mode: name the companion, change its pot colour, log watering, and see its state change without hardware.

## Data flow

```text
ESP32 + capacitive probe -> POST /api/readings -> Supabase plant_readings -> authenticated web app
```

The server assigns the observation time. The ESP32 sends an ADC value and its uptime; it does not need a real-time clock.

## Connecting Supabase and Vercel

1. Create a Supabase project and run [supabase/schema.sql](./supabase/schema.sql) in its SQL editor.
2. Create a Vercel project from this repository.
3. In Vercel, set the three variables from [.env.example](./.env.example). The Supabase secret key belongs only in Vercel, never in the browser or firmware.
4. Copy the deployed `/api/readings` URL and a generated device secret into the ESP32 sketch in [firmware](./firmware/) after it has been added.
5. Add authenticated browser reads after Supabase Auth is configured. The current browser experience intentionally stays in demo mode until those credentials exist.

## Care boundary

Sprout records moisture and helps you observe a pattern. It does not control a pump or decide watering by itself. During the learning period, treat its wording as a prompt to check the soil.
