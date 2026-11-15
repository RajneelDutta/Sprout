import { sendWelcomeNotification } from "../lib/push.js";

function getSecret() {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
}

function headers(secret, extra = {}) {
  return { apikey: secret, Authorization: `Bearer ${secret}`, ...extra };
}

function validSubscription(subscription) {
  try {
    const url = new URL(subscription?.endpoint);
    return (
      url.protocol === "https:" &&
      subscription.endpoint.length <= 2048 &&
      typeof subscription?.keys?.p256dh === "string" &&
      subscription.keys.p256dh.length <= 512 &&
      typeof subscription?.keys?.auth === "string" &&
      subscription.keys.auth.length <= 256
    );
  } catch {
    return false;
  }
}

function plantName(value) {
  if (value === undefined || value === null || value === "") return "Sprout";
  if (typeof value !== "string") return null;
  const clean = value.trim().replace(/[\u0000-\u001f\u007f]/g, "");
  return clean.length >= 1 && clean.length <= 24 ? clean : null;
}

function holidayUntil(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return false;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return false;
  const now = Date.now();
  if (timestamp <= now || timestamp > now + 90 * 86400000) return false;
  return new Date(timestamp).toISOString();
}

export default async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method === "GET") {
    if (!process.env.VAPID_PUBLIC_KEY) {
      return response.status(503).json({ error: "notifications_not_configured" });
    }
    return response.status(200).json({ publicKey: process.env.VAPID_PUBLIC_KEY });
  }

  if (request.method !== "POST" && request.method !== "DELETE") {
    response.setHeader("Allow", "GET, POST, DELETE");
    return response.status(405).json({ error: "method_not_allowed" });
  }

  const secret = getSecret();
  if (!process.env.SUPABASE_URL || !secret) {
    return response.status(503).json({ error: "notifications_not_configured" });
  }

  let body;
  try {
    body = typeof request.body === "string" ? JSON.parse(request.body) : request.body || {};
  } catch {
    return response.status(400).json({ error: "invalid_json_body" });
  }
  const { subscription, deviceId = "monstera-01" } = body;
  if (!validSubscription(subscription) || !/^[a-zA-Z0-9_-]{1,64}$/.test(deviceId)) {
    return response.status(400).json({ error: "invalid_subscription" });
  }
  const name = request.method === "POST" ? plantName(body.plantName) : "Sprout";
  if (!name) return response.status(400).json({ error: "invalid_plant_name" });
  const holiday = request.method === "POST" ? holidayUntil(body.holidayUntil) : undefined;
  if (holiday === false) {
    return response.status(400).json({ error: "holiday_until_must_be_a_future_date_within_90_days" });
  }

  try {
    const endpointFilter = encodeURIComponent(subscription.endpoint);
    const url = `${process.env.SUPABASE_URL}/rest/v1/push_subscriptions?endpoint=eq.${endpointFilter}`;
    if (request.method === "DELETE") {
      const result = await fetch(url, { method: "DELETE", headers: headers(secret) });
      if (!result.ok) throw new Error(`Subscription delete failed (${result.status})`);
      return response.status(204).end();
    }

    const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/push_subscriptions`, {
      method: "POST",
      headers: headers(secret, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      }),
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        device_id: deviceId,
        plant_name: name,
        ...(holiday !== undefined ? { holiday_until: holiday } : {}),
        updated_at: new Date().toISOString(),
      }),
    });
    if (!result.ok) throw new Error(`Subscription save failed (${result.status})`);
    if (body.sendWelcome === true) {
      await sendWelcomeNotification(subscription, name);
    }
    return response.status(201).json({ subscribed: true });
  } catch (error) {
    console.error("Push subscription request failed", error);
    return response.status(502).json({ error: "subscription_storage_failed" });
  }
}

