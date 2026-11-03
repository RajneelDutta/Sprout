create table if not exists public.plant_readings (
  id uuid primary key default gen_random_uuid(),
  device_id text not null default 'monstera-01',
  raw_adc integer not null check (raw_adc between 0 and 4095),
  uptime_ms bigint not null check (uptime_ms >= 0),
  observed_at timestamptz not null default now()
);
create index if not exists plant_readings_observed_at_idx on public.plant_readings (observed_at desc);
create table if not exists public.watering_events (
  id uuid primary key default gen_random_uuid(),
  watered_at timestamptz not null default now(),
  note text
);
alter table public.plant_readings enable row level security;
alter table public.watering_events enable row level security;
-- The ESP32 writes through the Vercel function using the service-role key.
-- Add authenticated policies for the signed-in plant keeper before enabling live browser reads.
