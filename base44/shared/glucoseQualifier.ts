// Dexcom's LOW and HIGH convention, stated once for the server.
//
// Dexcom does not report a measurement below 40 or above 400 mg/dL: those
// readings are simply LOW and HIGH. Printing 39 or 19 as though it were a
// measurement invents a number nobody measured, so every server-side surface
// that words a reading (notification titles and bodies, exported report text)
// uses these helpers instead of rounding the stored value itself.
//
// A reading keeps a number so continuity and math still work. The number is
// only ever the boundary, and it is never shown as if it were the reading.

export const GLUCOSE_REPORTED_MIN = 40;
export const GLUCOSE_REPORTED_MAX = 400;
export const MGDL_PER_MMOL = 18;

export type GlucoseQualifier = "low" | "high" | null;

/**
 * The state a reading is in: "low" strictly below 40, "high" strictly above
 * 400, null for a genuine measurement (exactly 40 and exactly 400 included).
 * An explicit stored qualifier always wins, because a source that said LOW
 * stored the boundary value rather than a measurement.
 */
export function glucoseReadingState(value: unknown, qualifier?: unknown): "low" | "high" | null {
  const q = String(qualifier ?? "").trim().toLowerCase();
  if (q === "low") return "low";
  if (q === "high") return "high";
  const n = value == null || String(value).trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < GLUCOSE_REPORTED_MIN) return "low";
  if (n > GLUCOSE_REPORTED_MAX) return "high";
  return null;
}

/** The qualifier a stored reading carries, or null. */
export function readingQualifier(value: unknown, qualifier?: unknown): GlucoseQualifier {
  return glucoseReadingState(value, qualifier);
}

/**
 * The display text and its unit. LOW and HIGH carry no numeral and no unit,
 * since mg/dL is meaningless for them.
 */
export function formatGlucoseReadingValue(
  value: unknown,
  qualifier: unknown,
  units: unknown,
): { text: string; unit: string } {
  const state = glucoseReadingState(value, qualifier);
  if (state === "low") return { text: "LOW", unit: "" };
  if (state === "high") return { text: "HIGH", unit: "" };
  const n = value == null || String(value).trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(n)) return { text: "-", unit: "" };
  const mmol = String(units ?? "").toLowerCase() === "mmol/l";
  return {
    text: mmol ? (n / MGDL_PER_MMOL).toFixed(1) : String(Math.round(n)),
    unit: mmol ? "mmol/L" : "mg/dL",
  };
}

/** Spoken form, because "LOW" alone is ambiguous out loud. */
export function glucoseReadingSpoken(value: unknown, qualifier: unknown, units: unknown): string {
  const state = glucoseReadingState(value, qualifier);
  if (state === "low") return `below ${GLUCOSE_REPORTED_MIN}`;
  if (state === "high") return `above ${GLUCOSE_REPORTED_MAX}`;
  const { text, unit } = formatGlucoseReadingValue(value, qualifier, units);
  return unit ? `${text} ${unit}` : text;
}

/**
 * Turn whatever a sensor sent into the pair we store: a number plus the
 * qualifier that says the number is a boundary, not a measurement.
 *
 * Both Dexcom sources send a word for an out-of-range reading on some paths
 * and a numeric sentinel (39 / 401) on others. Returns null when the value is
 * not a usable reading at all.
 */
export function qualifySourceReading(raw: unknown): { value: number; qualifier: GlucoseQualifier } | null {
  if (raw == null) return null;
  if (typeof raw === "string") {
    const word = raw.trim().toLowerCase();
    if (!word) return null;
    if (word === "low") return { value: GLUCOSE_REPORTED_MIN, qualifier: "low" };
    if (word === "high") return { value: GLUCOSE_REPORTED_MAX, qualifier: "high" };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return { value: n, qualifier: glucoseReadingState(n, null) };
}