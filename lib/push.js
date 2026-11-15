import webpush from "web-push";
import { estimateNextCheck } from "./prediction.js";

const DRY_THRESHOLD = 35;
const RECOVERY_THRESHOLD = 45;
const PREDICTION_WINDOW_HOURS = 24;
const WATERING_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const NOTIFICATION_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const STALE_GAP_MS = 3 * 60 * 60 * 1000;
const CALIBRATION = { dryAdc: 2800, wetAdc: 1735 };

function supabaseHeaders(secret, extra = {}) {
  return { apikey: secret, Authorization: `Bearer ${secret}`, ...extra };
}

function configured() {
  return Boolean(
    process.env.SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY) &&
      process.env.VAPID_PUBLIC_KEY &&
      process.env.VAPID_PRIVATE_KEY &&
      process.env.VAPID_SUBJECT,
  );
}

function rawToPercent(rawAdc) {
  const percentage =
    ((CALIBRATION.dryAdc - Number(rawAdc)) /
      (CALIBRATION.dryAdc - CALIBRATION.wetAdc)) *
    100;
  return Math.round(Math.max(0, Math.min(100, percentage)));
}

function displayName(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "Sprout";
}

function hoursText(hours) {
  if (hours < 1) return "less than an hour";
  const rounded = Math.round(hours);
  return `${rounded} hour${rounded === 1 ? "" : "s"}`;
}

function cooldownActive(timestamp, now = Date.now()) {
  const time = Date.parse(timestamp || "");
  return Number.isFinite(time) && now - time < NOTIFICATION_COOLDOWN_MS;
}

function holidayActive(value, now = Date.now()) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) && time > now;
}

function awayCopy(holidayUntil, normal, away) {
  return holidayActive(holidayUntil) ? away : normal;
}

async function removeExpiredSubscription(endpoint) {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  await fetch(
    `${process.env.SUPABASE_URL}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
    { method: "DELETE", headers: supabaseHeaders(secret) },
  );
}

async function sendToSubscribers(deviceId, payloadOrBuilder) {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const query = new URLSearchParams({
    select: "endpoint,p256dh,auth,plant_name,holiday_until",
    device_id: `eq.${deviceId}`,
  });
  const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/push_subscriptions?${query}`, {
    headers: supabaseHeaders(secret),
  });
  if (!result.ok) throw new Error(`Push subscription read failed (${result.status})`);

  const subscriptions = await result.json();
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );

  const results = await Promise.allSettled(
    subscriptions.map(async ({ endpoint, p256dh, auth, plant_name, holiday_until }) => {
      try {
        const payload =
          typeof payloadOrBuilder === "function"
            ? payloadOrBuilder(displayName(plant_name), holiday_until)
            : payloadOrBuilder;
        await webpush.sendNotification(
          { endpoint, keys: { p256dh, auth } },
          JSON.stringify(payload),
          { TTL: 21600 },
        );
      } catch (error) {
        if (error?.statusCode === 404 || error?.statusCode === 410) {
          await removeExpiredSubscription(endpoint);
          return;
        }
        throw error;
      }
    }),
  );
  return results.filter((result) => result.status === "fulfilled").length;
}

export async function sendWelcomeNotification(subscription, plantName = "Sprout") {
  if (!configured()) throw new Error("Push is not configured");
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
  const name = displayName(plantName);
  await webpush.sendNotification(
    subscription,
    JSON.stringify({
      title: `${name} alerts are on`,
      body: `I’ll nudge you when ${name} needs a soil check.`,
      tag: "sprout-welcome",
      url: "/",
    }),
    { TTL: 300 },
  );
}

async function readAlertState(deviceId, secret) {
  const query = new URLSearchParams({
    select: "dry_active,last_dry_alert_at,last_prediction_alert_at,last_stale_alert_at",
    device_id: `eq.${deviceId}`,
    limit: "1",
  });
  const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/notification_state?${query}`, {
    headers: supabaseHeaders(secret),
  });
  if (!result.ok) throw new Error(`Notification state read failed (${result.status})`);
  return (await result.json())[0] || {};
}

async function writeAlertState(deviceId, patch, secret) {
  const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/notification_state`, {
    method: "POST",
    headers: supabaseHeaders(secret, {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    }),
    body: JSON.stringify({ device_id: deviceId, ...patch, updated_at: new Date().toISOString() }),
  });
  if (!result.ok) throw new Error(`Notification state write failed (${result.status})`);
}

async function readRecentReadings(deviceId, secret) {
  const query = new URLSearchParams({
    select: "raw_adc,observed_at",
    device_id: `eq.${deviceId}`,
    order: "observed_at.desc",
    limit: "24",
  });
  const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/plant_readings?${query}`, {
    headers: supabaseHeaders(secret),
  });
  if (!result.ok) throw new Error(`Reading history lookup failed (${result.status})`);
  const rows = await result.json();
  return rows.reverse().map((row) => ({
    moisture: rawToPercent(row.raw_adc),
    observedAt: row.observed_at,
  }));
}

async function readLatestWatering(deviceId, secret) {
  const query = new URLSearchParams({
    select: "watered_at",
    device_id: `eq.${deviceId}`,
    order: "watered_at.desc",
    limit: "1",
  });
  const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/watering_events?${query}`, {
    headers: supabaseHeaders(secret),
  });
  if (!result.ok) throw new Error(`Watering history lookup failed (${result.status})`);
  return (await result.json())[0]?.watered_at || null;
}

export async function processMoistureAlert({ deviceId, moisture }) {
  if (!configured()) return { sent: false, reason: "not_configured" };
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const [current, recentReadings, latestWatering] = await Promise.all([
    readAlertState(deviceId, secret),
    readRecentReadings(deviceId, secret),
    readLatestWatering(deviceId, secret),
  ]);
  const now = Date.now();

  const wateredAt = Date.parse(latestWatering || "");
  if (Number.isFinite(wateredAt) && now - wateredAt >= 0 && now - wateredAt < WATERING_COOLDOWN_MS) {
    if (current.dry_active) await writeAlertState(deviceId, { dry_active: false }, secret);
    return { sent: false, reason: "watering_cooldown" };
  }

  const prediction = estimateNextCheck(recentReadings);
  const previous = recentReadings.at(-2);
  const latest = recentReadings.at(-1);
  const gapMs = latest && previous
    ? Date.parse(latest.observedAt) - Date.parse(previous.observedAt)
    : 0;

  // Without a scheduled job, the safest stale signal is a notification when
  // the sensor comes back after a long gap.
  if (gapMs >= STALE_GAP_MS && !cooldownActive(current.last_stale_alert_at, now)) {
    const recipientCount = await sendToSubscribers(deviceId, (name, holidayUntil) => ({
      title: awayCopy(holidayUntil, `${name} missed a check-in`, `${name} is back online`),
      body: awayCopy(
        holidayUntil,
        `I didn’t hear from the sensor for ${hoursText(gapMs / 3600000)}. It’s back at ${moisture}%. Check the ESP32 cable or Wi-Fi if this repeats.`,
        `The sensor was quiet for ${hoursText(gapMs / 3600000)} and is back at ${moisture}%. Holiday mode is watching; check the setup when you return.`,
      ),
      tag: `sprout-stale-${deviceId}`,
      url: "/",
    }));
    if (recipientCount > 0) {
      await writeAlertState(deviceId, { last_stale_alert_at: new Date().toISOString() }, secret);
      return { sent: true, kind: "stale_recovery" };
    }
  }

  if (moisture < DRY_THRESHOLD && !current.dry_active) {
    const recipientCount = await sendToSubscribers(deviceId, (name, holidayUntil) => ({
      title: awayCopy(holidayUntil, `${name} may be thirsty`, `${name} is drying while you’re away`),
      body: awayCopy(
        holidayUntil,
        `Soil moisture is ${moisture}%. Feel the top 3–5 cm before watering.`,
        `Moisture is ${moisture}%. Holiday mode is watching; no action is expected until you’re home.`,
      ),
      tag: `sprout-dry-${deviceId}`,
      url: "/",
    }));
    if (recipientCount === 0) return { sent: false, reason: "no_subscribers" };
    await writeAlertState(deviceId, {
      dry_active: true,
      last_dry_alert_at: new Date().toISOString(),
    }, secret);
    return { sent: true, kind: "dry" };
  }

  if (moisture >= RECOVERY_THRESHOLD && current.dry_active) {
    await writeAlertState(deviceId, { dry_active: false }, secret);
  }

  if (
    prediction.status === "estimate" &&
    prediction.hoursUntilThreshold <= PREDICTION_WINDOW_HOURS &&
    !cooldownActive(current.last_prediction_alert_at, now)
  ) {
    const recipientCount = await sendToSubscribers(deviceId, (name, holidayUntil) => ({
      title: awayCopy(holidayUntil, `${name} is drying steadily`, `${name} is drying while you’re away`),
      body: awayCopy(
        holidayUntil,
        `Moisture is ${moisture}% and may reach the check line in about ${hoursText(prediction.hoursUntilThreshold)}. Feel the soil when you can.`,
        `Moisture is ${moisture}% and may reach the check line in about ${hoursText(prediction.hoursUntilThreshold)}. Holiday mode is watching; no action is expected until you’re home.`,
      ),
      tag: `sprout-prediction-${deviceId}`,
      url: "/",
    }));
    if (recipientCount > 0) {
      await writeAlertState(deviceId, {
        last_prediction_alert_at: new Date().toISOString(),
      }, secret);
      return { sent: true, kind: "prediction" };
    }
  }

  return { sent: false, reason: "no_transition" };
}
