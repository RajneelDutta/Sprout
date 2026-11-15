import test from "node:test";
import assert from "node:assert/strict";
import { estimateNextCheck } from "./prediction.js";

function readings(values, intervalHours = 1) {
  const start = Date.parse("2026-01-01T00:00:00Z");
  return values.map((moisture, index) => ({
    moisture,
    observedAt: new Date(start + index * intervalHours * 3600000).toISOString(),
  }));
}

test("does not estimate from the current three hourly readings", () => {
  const result = estimateNextCheck(readings([94, 92, 90]));
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.hoursUntilThreshold, null);
});

test("requires a real time span, not just a large batch of same-time readings", () => {
  const result = estimateNextCheck(
    readings([94, 93, 92, 91, 90, 89], 0),
  );
  assert.equal(result.status, "insufficient_data");
});

test("ignores small hourly noise instead of inventing a dry-down", () => {
  const result = estimateNextCheck(readings([80, 80.1, 79.9, 80, 80.1, 80]));
  assert.equal(result.status, "no_decline");
  assert.equal(result.hoursUntilThreshold, null);
});

test("estimates a threshold crossing from a sustained decline", () => {
  const result = estimateNextCheck(readings([80, 77, 74, 71, 68, 65, 62]));
  assert.equal(result.status, "estimate");
  assert.ok(result.hoursUntilThreshold > 0);
  assert.equal(result.estimatedAt, "2026-01-01T15:00:00.000Z");
});

test("reports a check now when the latest reading is already low", () => {
  const result = estimateNextCheck(readings([55, 50, 45, 40, 37, 34]));
  assert.equal(result.status, "check_now");
  assert.equal(result.hoursUntilThreshold, 0);
});

test("drops malformed readings without crashing", () => {
  const result = estimateNextCheck([
    ...readings([80, 78, 76, 74, 72, 70]),
    { moisture: "unknown", observedAt: "not a date" },
  ]);
  assert.equal(result.status, "estimate");
  assert.equal(result.sampleCount, 6);
});
