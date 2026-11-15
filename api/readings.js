import { processMoistureAlert } from "../lib/push.js";

const calibration = { dryAdc: 2800, wetAdc: 1735 };

function rawToPercent(rawAdc) {
  const percentage =
    ((calibration.dryAdc - rawAdc) /
      (calibration.dryAdc - calibration.wetAdc)) *
    100;
  return Math.round(Math.max(0, Math.min(100, percentage)));
}

export default async function handler(request, response) {
  if (request.method !== "GET" && request.method !== "POST") {
    response.setHeader("Allow", "GET, POST");
    return response.status(405).json({ error: "method_not_allowed" });
  }

  const supabaseSecret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (
    !process.env.SUPABASE_URL ||
    !supabaseSecret ||
    (request.method === "POST" && !process.env.DEVICE_INGEST_SECRET)
  ) {
    return response.status(503).json({ error: "sensor_ingestion_not_configured" });
  }

  if (request.method === "GET") {
    const deviceId = request.query?.deviceId || "monstera-01";
    const requestedLimit = Number.parseInt(request.query?.limit || "168", 10);
    if (typeof deviceId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(deviceId)) {
      return response.status(400).json({ error: "invalid_device_id" });
    }
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 168) {
      return response.status(400).json({ error: "limit_must_be_between_1_and_168" });
    }

    const query = new URLSearchParams({
      select: "id,device_id,raw_adc,uptime_ms,observed_at",
      device_id: `eq.${deviceId}`,
      order: "observed_at.desc",
      limit: String(requestedLimit),
    });

    try {
      const result = await fetch(
        process.env.SUPABASE_URL + "/rest/v1/plant_readings?" + query,
        {
          headers: {
            apikey: supabaseSecret,
            Authorization: "Bearer " + supabaseSecret,
          },
        },
      );
      const responseText = await result.text();
      if (!result.ok) {
        console.error("Supabase read failed", result.status, responseText);
        return response.status(502).json({ error: "reading_storage_failed" });
      }

      const rows = JSON.parse(responseText);
      const readings = rows.reverse().map((row) => ({
        id: row.id,
        deviceId: row.device_id,
        rawAdc: row.raw_adc,
        uptimeMs: Number(row.uptime_ms),
        observedAt: row.observed_at,
      }));

      response.setHeader("Cache-Control", "no-store");
      return response.status(200).json({
        latest: readings.at(-1) || null,
        readings,
      });
    } catch (error) {
      console.error("Supabase read request failed", error);
      return response.status(502).json({ error: "reading_storage_unavailable" });
    }
  }

  if (request.headers["x-device-secret"] !== process.env.DEVICE_INGEST_SECRET) {
    return response.status(401).json({ error: "invalid_device_secret" });
  }

  let body;
  try {
    body =
      typeof request.body === "string"
        ? JSON.parse(request.body)
        : request.body || {};
  } catch {
    return response.status(400).json({ error: "invalid_json_body" });
  }

  const { rawAdc, uptimeMs, deviceId = "monstera-01" } = body;

  if (!Number.isInteger(rawAdc) || rawAdc < 0 || rawAdc > 4095) {
    return response
      .status(400)
      .json({ error: "rawAdc_must_be_an_integer_between_0_and_4095" });
  }

  if (!Number.isInteger(uptimeMs) || uptimeMs < 0) {
    return response
      .status(400)
      .json({ error: "uptimeMs_must_be_a_non_negative_integer" });
  }

  if (typeof deviceId !== "string" || deviceId.length < 1 || deviceId.length > 64) {
    return response.status(400).json({ error: "invalid_device_id" });
  }

  try {
    const insert = await fetch(
      process.env.SUPABASE_URL + "/rest/v1/plant_readings",
      {
        method: "POST",
        headers: {
          apikey: supabaseSecret,
          Authorization: "Bearer " + supabaseSecret,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify([
          { device_id: deviceId, raw_adc: rawAdc, uptime_ms: uptimeMs },
        ]),
      },
    );

    const responseText = await insert.text();
    if (!insert.ok) {
      console.error("Supabase insert failed", insert.status, responseText);
      return response.status(502).json({ error: "reading_storage_failed" });
    }

    const result = JSON.parse(responseText);
    const reading = Array.isArray(result) ? result[0] : result;
    if (!reading?.id || !reading?.observed_at) {
      console.error("Supabase insert returned an unexpected response");
      return response.status(502).json({ error: "reading_storage_failed" });
    }

    try {
      await processMoistureAlert({
        deviceId,
        moisture: rawToPercent(rawAdc),
      });
    } catch (error) {
      console.error("Moisture notification check failed", error);
    }

    return response
      .status(201)
      .json({ id: reading.id, observedAt: reading.observed_at });
  } catch (error) {
    console.error("Supabase request failed", error);
    return response.status(502).json({ error: "reading_storage_unavailable" });
  }
}
