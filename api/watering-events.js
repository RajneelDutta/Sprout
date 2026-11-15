const DEFAULT_DEVICE_ID = "monstera-01";
const MAX_NOTE_LENGTH = 240;
const MIN_EVENT_GAP_MS = 6 * 60 * 60 * 1000;

function getSecret() {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
}

function supabaseHeaders(secret, extra = {}) {
  return {
    apikey: secret,
    Authorization: `Bearer ${secret}`,
    ...extra,
  };
}

function validDeviceId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

function parseBody(request) {
  if (typeof request.body === "string") return JSON.parse(request.body);
  return request.body || {};
}

function eventPayload(row) {
  return {
    id: row.id,
    deviceId: row.device_id,
    wateredAt: row.watered_at,
    note: row.note || null,
  };
}

export default async function handler(request, response) {
  if (request.method !== "GET" && request.method !== "POST") {
    response.setHeader("Allow", "GET, POST");
    return response.status(405).json({ error: "method_not_allowed" });
  }

  if (request.method === "POST") {
    const allowedOrigin = process.env.APP_ORIGIN || "https://sprout-monstera.vercel.app";
    if (request.headers.origin !== allowedOrigin) {
      return response.status(403).json({ error: "invalid_origin" });
    }
  }

  const secret = getSecret();
  if (!process.env.SUPABASE_URL || !secret) {
    return response.status(503).json({ error: "watering_events_not_configured" });
  }

  let deviceId = request.query?.deviceId || DEFAULT_DEVICE_ID;
  if (request.method === "POST") {
    try {
      const body = parseBody(request);
      deviceId = body.deviceId || DEFAULT_DEVICE_ID;
    } catch {
      return response.status(400).json({ error: "invalid_json_body" });
    }
  }
  if (!validDeviceId(deviceId)) {
    return response.status(400).json({ error: "invalid_device_id" });
  }

  if (request.method === "GET") {
    const requestedLimit = Number.parseInt(request.query?.limit || "24", 10);
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 90) {
      return response.status(400).json({ error: "limit_must_be_between_1_and_90" });
    }

    const query = new URLSearchParams({
      select: "id,device_id,watered_at,note",
      device_id: `eq.${deviceId}`,
      order: "watered_at.desc",
      limit: String(requestedLimit),
    });
    try {
      const result = await fetch(`${process.env.SUPABASE_URL}/rest/v1/watering_events?${query}`, {
        headers: supabaseHeaders(secret),
      });
      const responseText = await result.text();
      if (!result.ok) {
        console.error("Supabase watering-event read failed", result.status, responseText);
        return response.status(502).json({ error: "watering_event_storage_failed" });
      }
      const rows = JSON.parse(responseText);
      response.setHeader("Cache-Control", "no-store");
      return response.status(200).json({
        events: rows.map(eventPayload),
      });
    } catch (error) {
      console.error("Supabase watering-event read request failed", error);
      return response.status(502).json({ error: "watering_event_storage_unavailable" });
    }
  }

  let body;
  try {
    body = parseBody(request);
  } catch {
    return response.status(400).json({ error: "invalid_json_body" });
  }

  const wateredAt = body.wateredAt ? Date.parse(body.wateredAt) : Date.now();
  const now = Date.now();
  if (!Number.isFinite(wateredAt) || wateredAt > now + 5 * 60 * 1000 || wateredAt < now - 7 * 86400000) {
    return response.status(400).json({ error: "watered_at_must_be_within_the_last_7_days" });
  }
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > MAX_NOTE_LENGTH)) {
    return response.status(400).json({ error: "note_must_be_240_characters_or_less" });
  }

  try {
    const recentQuery = new URLSearchParams({
      select: "id,device_id,watered_at,note",
      device_id: `eq.${deviceId}`,
      order: "watered_at.desc",
      limit: "1",
    });
    const recent = await fetch(`${process.env.SUPABASE_URL}/rest/v1/watering_events?${recentQuery}`, {
      headers: supabaseHeaders(secret),
    });
    if (!recent.ok) throw new Error(`Recent watering-event read failed (${recent.status})`);
    const recentRows = await recent.json();
    if (recentRows[0] && wateredAt - Date.parse(recentRows[0].watered_at) < MIN_EVENT_GAP_MS) {
      return response.status(409).json({
        error: "watering_event_too_close",
        latest: eventPayload(recentRows[0]),
      });
    }

    const insert = await fetch(`${process.env.SUPABASE_URL}/rest/v1/watering_events`, {
      method: "POST",
      headers: supabaseHeaders(secret, {
        "Content-Type": "application/json",
        Prefer: "return=representation",
      }),
      body: JSON.stringify([
        {
          device_id: deviceId,
          watered_at: new Date(wateredAt).toISOString(),
          note: body.note?.trim() || null,
        },
      ]),
    });
    const responseText = await insert.text();
    if (!insert.ok) {
      console.error("Supabase watering-event insert failed", insert.status, responseText);
      return response.status(502).json({ error: "watering_event_storage_failed" });
    }
    const rows = JSON.parse(responseText);
    if (!rows[0]?.id || !rows[0]?.watered_at) {
      return response.status(502).json({ error: "watering_event_storage_failed" });
    }
    return response.status(201).json({ event: eventPayload(rows[0]) });
  } catch (error) {
    console.error("Supabase watering-event request failed", error);
    return response.status(502).json({ error: "watering_event_storage_unavailable" });
  }
}
