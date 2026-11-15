const DEFAULTS = {
  minReadings: 6,
  minSpanHours: 4,
  targetPercent: 35,
  noiseFloorPerHour: 0.15,
};

function finiteReading(reading) {
  const moisture = Number(reading?.moisture);
  const timestamp = Date.parse(reading?.observedAt || "");
  return Number.isFinite(moisture) && Number.isFinite(timestamp)
    ? { moisture, timestamp }
    : null;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return NaN;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function robustSlopePerHour(readings) {
  const slopes = [];
  for (let first = 0; first < readings.length - 1; first += 1) {
    for (let second = first + 1; second < readings.length; second += 1) {
      const elapsedHours =
        (readings[second].timestamp - readings[first].timestamp) / 3600000;
      if (elapsedHours > 0) {
        slopes.push(
          (readings[second].moisture - readings[first].moisture) / elapsedHours,
        );
      }
    }
  }
  return median(slopes);
}

/**
 * Estimate when the current dry-down may cross the notification threshold.
 * This is deliberately conservative: it requires enough real history and a
 * measurable decline before it will produce a time estimate.
 */
export function estimateNextCheck(input, options = {}) {
  const config = { ...DEFAULTS, ...options };
  const readings = (Array.isArray(input) ? input : [])
    .map(finiteReading)
    .filter(Boolean)
    .sort((a, b) => a.timestamp - b.timestamp);
  const latest = readings.at(-1);
  const spanHours = latest
    ? (latest.timestamp - readings[0].timestamp) / 3600000
    : 0;
  const base = {
    sampleCount: readings.length,
    spanHours: Number(spanHours.toFixed(2)),
    latestMoisture: latest?.moisture ?? null,
    targetPercent: config.targetPercent,
    slopePerHour: null,
    hoursUntilThreshold: null,
    estimatedAt: null,
  };

  if (
    !latest ||
    readings.length < config.minReadings ||
    spanHours < config.minSpanHours
  ) {
    return { ...base, status: "insufficient_data" };
  }

  const slopePerHour = robustSlopePerHour(readings);
  const normalizedSlope = Number.isFinite(slopePerHour)
    ? Number(slopePerHour.toFixed(3))
    : null;
  const withSlope = { ...base, slopePerHour: normalizedSlope };

  if (latest.moisture <= config.targetPercent) {
    return { ...withSlope, status: "check_now", hoursUntilThreshold: 0 };
  }

  if (
    !Number.isFinite(slopePerHour) ||
    slopePerHour >= -Math.abs(config.noiseFloorPerHour)
  ) {
    return { ...withSlope, status: "no_decline" };
  }

  const hoursUntilThreshold =
    (latest.moisture - config.targetPercent) / -slopePerHour;
  const estimatedAt = new Date(
    latest.timestamp + hoursUntilThreshold * 3600000,
  ).toISOString();
  return {
    ...withSlope,
    status: "estimate",
    hoursUntilThreshold: Number(hoursUntilThreshold.toFixed(1)),
    estimatedAt,
  };
}

export const predictionDefaults = Object.freeze({ ...DEFAULTS });
