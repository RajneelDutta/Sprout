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
  device_id text not null default 'monstera-01',
  watered_at timestamptz not null default now(),
  note text
);
alter table public.watering_events add column if not exists device_id text not null default 'monstera-01';
create index if not exists watering_events_device_watered_at_idx on public.watering_events (device_id, watered_at desc);
alter table public.plant_readings enable row level security;
alter table public.watering_events enable row level security;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  device_id text not null default 'monstera-01',
  plant_name text not null default 'Sprout',
  holiday_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.push_subscriptions add column if not exists plant_name text not null default 'Sprout';
alter table public.push_subscriptions add column if not exists holiday_until timestamptz;
create index if not exists push_subscriptions_device_id_idx on public.push_subscriptions (device_id);

create table if not exists public.notification_state (
  device_id text primary key,
  dry_active boolean not null default false,
  last_dry_alert_at timestamptz,
  last_prediction_alert_at timestamptz,
  last_stale_alert_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.notification_state add column if not exists last_prediction_alert_at timestamptz;
alter table public.notification_state add column if not exists last_stale_alert_at timestamptz;

alter table public.push_subscriptions enable row level security;
alter table public.notification_state enable row level security;

grant select, insert, update, delete on table public.push_subscriptions to service_role;
grant select, insert, update on table public.notification_state to service_role;
grant select, insert, update on table public.watering_events to service_role;
-- The ESP32 writes through the Vercel function using the service-role key.
-- Add authenticated policies for the signed-in plant keeper before enabling live browser reads.
