import webpush from "web-push";

const DRY_THRESHOLD = 35;
const RECOVERY_THRESHOLD = 45;

function supabaseHeaders(secret, extra = {}) {
  return {
    apikey: secret,
    Authorization: `Bearer ${secret}`,
    ...extra,
  };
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

async function removeExpiredSubscription(endpoint) {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  await fetch(
    `${process.env.SUPABASE_URL}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
    { method: "DELETE", headers: supabaseHeaders(secret) },
  );
}

async function sendToSubscribers(deviceId, payload) {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const query = new URLSearchParams({
    select: "endpoint,p256dh,auth",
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
    subscriptions.map(async ({ endpoint, p256dh, auth }) => {
      try {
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

export async function sendWelcomeNotification(subscription) {
  if (!configured()) throw new Error("Push is not configured");
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
  await webpush.sendNotification(
    subscription,
    JSON.stringify({
      title: "Sprout alerts are on",
      body: "I’ll nudge you when the soil falls below 35%.",
      tag: "sprout-welcome",
      url: "/",
    }),
    { TTL: 300 },
  );
}

async function readAlertState(deviceId, secret) {
  const query = new URLSearchParams({
    select: "dry_active",
    device_id: `eq.${deviceId}`,
    limit: "1",
  });
  const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/notification_state?${query}`, {
    headers: supabaseHeaders(secret),
  });
  if (!result.ok) throw new Error(`Notification state read failed (${result.status})`);
  return (await result.json())[0] || null;
}

async function writeAlertState(deviceId, dryActive, secret) {
  const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/notification_state`, {
    method: "POST",
    headers: supabaseHeaders(secret, {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    }),
    body: JSON.stringify({
      device_id: deviceId,
      dry_active: dryActive,
      last_dry_alert_at: dryActive ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!result.ok) throw new Error(`Notification state write failed (${result.status})`);
}

export async function processMoistureAlert({ deviceId, moisture }) {
  if (!configured()) return { sent: false, reason: "not_configured" };
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const current = await readAlertState(deviceId, secret);

  if (moisture < DRY_THRESHOLD && !current?.dry_active) {
    const recipientCount = await sendToSubscribers(deviceId, {
      title: "Sprout may be thirsty",
      body: `Soil moisture fell to ${moisture}%. Feel the top 3–5 cm before watering.`,
      tag: `sprout-dry-${deviceId}`,
      url: "/",
    });
    if (recipientCount === 0) return { sent: false, reason: "no_subscribers" };
    await writeAlertState(deviceId, true, secret);
    return { sent: true };
  }

  if (moisture >= RECOVERY_THRESHOLD && current?.dry_active) {
    await writeAlertState(deviceId, false, secret);
  }
  return { sent: false, reason: "no_transition" };
}
