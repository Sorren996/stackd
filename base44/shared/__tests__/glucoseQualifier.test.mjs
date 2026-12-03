import test from "node:test";
import assert from "node:assert/strict";

import {
  glucoseReadingState,
  formatGlucoseReadingValue,
  glucoseReadingSpoken,
  qualifySourceReading,
} from "../glucoseQualifier.ts";
import { buildNotificationCopy, normalizeSamples } from "../notificationCore.ts";

// Dexcom's LOW/HIGH convention on the server: the boundary is stored so math
// keeps working, but no server surface ever words it as a measurement.

test("a numeric reading below 40 is LOW, 40 itself is a measurement", () => {
  assert.equal(glucoseReadingState(39), "low");
  assert.equal(glucoseReadingState(19), "low");
  assert.equal(glucoseReadingState(40), null);
  assert.equal(glucoseReadingState(400), null);
  assert.equal(glucoseReadingState(401), "high");
});

test("LOW and HIGH carry no numeral and no unit", () => {
  assert.deepEqual(formatGlucoseReadingValue(39, null, "mg/dL"), { text: "LOW", unit: "" });
  assert.deepEqual(formatGlucoseReadingValue(401, null, "mg/dL"), { text: "HIGH", unit: "" });
  assert.deepEqual(formatGlucoseReadingValue(400, "high", "mg/dL"), { text: "HIGH", unit: "" });
  assert.deepEqual(formatGlucoseReadingValue(40, "low", "mg/dL"), { text: "LOW", unit: "" });
});

test("a measurement keeps its unit, in either display unit", () => {
  assert.deepEqual(formatGlucoseReadingValue(133, null, "mg/dL"), { text: "133", unit: "mg/dL" });
  assert.deepEqual(formatGlucoseReadingValue(133, null, "mmol/L"), { text: "7.4", unit: "mmol/L" });
});

test("spoken form names the boundary", () => {
  assert.equal(glucoseReadingSpoken(39, null, "mg/dL"), "below 40");
  assert.equal(glucoseReadingSpoken(401, null, "mg/dL"), "above 400");
  assert.equal(glucoseReadingSpoken(133, null, "mg/dL"), "133 mg/dL");
});

test("a source word and a numeric sentinel both become boundary + qualifier", () => {
  assert.deepEqual(qualifySourceReading("Low"), { value: 40, qualifier: "low" });
  assert.deepEqual(qualifySourceReading("HIGH"), { value: 400, qualifier: "high" });
  assert.deepEqual(qualifySourceReading(39), { value: 39, qualifier: "low" });
  assert.deepEqual(qualifySourceReading(401), { value: 401, qualifier: "high" });
  assert.deepEqual(qualifySourceReading(133), { value: 133, qualifier: null });
  assert.equal(qualifySourceReading("nonsense"), null);
  assert.equal(qualifySourceReading(null), null);
});

test("a reading carries its qualifier into the notification sample", () => {
  const samples = normalizeSamples([
    { id: "a", value: 40, recorded_at: "2026-11-06T11:55:00.000Z", source: "dexcom_share", value_qualifier: "low" },
  ], Date.parse("2026-11-06T12:00:00.000Z"));
  assert.equal(samples.length, 1);
  assert.equal(samples[0].qualifier, "low");
});

test("a LOW reading never announces itself as a numeral with a unit", () => {
  const copy = buildNotificationCopy({
    category: "urgent_low",
    value: 40,
    valueQualifier: "low",
    units: "mg/dL",
    timeZone: "UTC",
    showDetails: true,
    readingAt: Date.parse("2026-11-06T11:55:00.000Z"),
    nowMs: Date.parse("2026-11-06T12:00:00.000Z"),
  });
  assert.equal(copy.title, "LOW");
  assert.ok(!copy.title.includes("mg/dL"));
});

test("an ordinary reading still announces its number and unit", () => {
  const copy = buildNotificationCopy({
    category: "above_range",
    value: 219,
    units: "mg/dL",
    timeZone: "UTC",
    showDetails: true,
    readingAt: Date.parse("2026-11-06T11:55:00.000Z"),
    nowMs: Date.parse("2026-11-06T12:00:00.000Z"),
  });
  assert.equal(copy.title, "219 mg/dL");
});