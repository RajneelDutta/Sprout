export default async function handler(request, response) {
  if (request.method !== "POST") { response.setHeader("Allow", "POST"); return response.status(405).json({ error: "method_not_allowed" }); }
  const supabaseSecret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.SUPABASE_URL || !supabaseSecret || !process.env.DEVICE_INGEST_SECRET) return response.status(503).json({ error: "sensor_ingestion_not_configured" });
  if (request.headers["x-device-secret"] !== process.env.DEVICE_INGEST_SECRET) return response.status(401).json({ error: "invalid_device_secret" });
  const { rawAdc, uptimeMs, deviceId = "monstera-01" } = request.body || {};
  if (!Number.isInteger(rawAdc) || rawAdc < 0 || rawAdc > 4095) return response.status(400).json({ error: "rawAdc_must_be_an_integer_between_0_and_4095" });
  if (!Number.isInteger(uptimeMs) || uptimeMs < 0) return response.status(400).json({ error: "uptimeMs_must_be_a_non_negative_integer" });
  const insert = await fetch(process.env.SUPABASE_URL + "/rest/v1/plant_readings", {
    method: "POST",
    headers: { apikey: supabaseSecret, Authorization: "Bearer " + supabaseSecret, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify([{ device_id: deviceId, raw_adc: rawAdc, uptime_ms: uptimeMs }])
  });
  if (!insert.ok) { console.error("Supabase insert failed", insert.status, await insert.text()); return response.status(502).json({ error: "reading_storage_failed" }); }
  const reading = (await insert.json())[0];
  return response.status(201).json({ id: reading.id, observedAt: reading.observed_at });
}
