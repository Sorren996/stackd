/**
 * Glucose unit conversion — display layer only.
 *
 * ALL internal logic, storage, and calculations remain in mg/dL.
 * This utility converts only at the render/display layer. One source of
 * truth: the setting only changes presentation, never the underlying data.
 *
 * Conversion: mmol/L = mg/dL ÷ 18 (standard convention).
 * mmol/L values always display with exactly ONE decimal place.
 *
 * Rounding accuracy: always convert and round ONCE from the raw mg/dL value.
 * Never compute a displayed delta from already-rounded displayed values.
 */

const STORAGE_KEY = "glucose_units";
const EVENT_NAME = "glucose-units-updated";

/** Read the current display unit preference. Defaults to "mg/dL". */
export function getGlucoseUnits() {
  if (typeof window === "undefined") return "mg/dL";
  const v = window.localStorage.getItem(STORAGE_KEY);
  return v === "mmol/L" ? "mmol/L" : "mg/dL";
}

/** Save the preference to localStorage and dispatch a global event so
 *  every glucose display re-renders immediately. */
export function setGlucoseUnits(units) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, units);
  window.dispatchEvent(new Event(EVENT_NAME));
  // Also dispatch the settings events that graphs already listen for,
  // so reference labels and chart ticks refresh.
  window.dispatchEvent(new Event("target-range-updated"));
  window.dispatchEvent(new Event("insulin-settings-updated"));
}

/** Convenience boolean. */
export function isMmolMode() {
  return getGlucoseUnits() === "mmol/L";
}

/**
 * Convert a raw mg/dL value to the display unit, rounded once.
 * Returns a Number (not a string). Returns null for invalid input.
 *  - mg/dL mode: returns the rounded integer value.
 *  - mmol/L mode: returns the value ÷ 18, rounded to 1 decimal.
 */
export function convertGlucose(mgdl) {
  const n = Number(mgdl);
  if (!Number.isFinite(n)) return null;
  if (!isMmolMode()) return Math.round(n);
  return Math.round((n / 18) * 10) / 10;
}

/**
 * Format a glucose VALUE for display.
 *  - mg/dL: "190" (integer, no decimals)
 *  - mmol/L: "10.6" (always 1 decimal)
 */
export function formatGlucose(mgdl) {
  const n = Number(mgdl);
  if (!Number.isFinite(n)) return "-";
  if (!isMmolMode()) return String(Math.round(n));
  return (Math.round((n / 18) * 10) / 10).toFixed(1);
}

/**
 * Format a glucose DELTA for display (e.g., rise from pre-meal).
 * Computes from the RAW mg/dL delta, then converts and rounds once.
 *  - mg/dL: "+40" (signed integer)
 *  - mmol/L: "+2.2" (signed, 1 decimal)
 */
export function formatGlucoseDelta(mgdlDelta) {
  const n = Number(mgdlDelta);
  if (!Number.isFinite(n)) return "";
  const sign = n > 0 ? "+" : "";
  if (!isMmolMode()) return `${sign}${Math.round(n)}`;
  const mmol = Math.round((n / 18) * 10) / 10;
  return `${sign}${mmol.toFixed(1)}`;
}

/**
 * Format a glucose ABSOLUTE delta (no sign).
 *  - mg/dL: "40"
 *  - mmol/L: "2.2"
 */
export function formatGlucoseAbsDelta(mgdlDelta) {
  const n = Number(Math.abs(mgdlDelta));
  if (!Number.isFinite(n)) return "";
  if (!isMmolMode()) return String(Math.round(n));
  return (Math.round((n / 18) * 10) / 10).toFixed(1);
}

// ── Dexcom's LOW and HIGH convention ────────────────────────────────────────
//
// Dexcom does not report a measurement below 40 or above 400 mg/dL: those are
// LOW and HIGH. A reading keeps its number so continuity and math still work,
// but the number is never printed as though it were measured. Every surface
// that shows a reading value goes through these helpers — never a local
// Math.round or a raw formatGlucose on a reading.

export const GLUCOSE_REPORTED_MIN = 40;
export const GLUCOSE_REPORTED_MAX = 400;

/**
 * The state a reading is in: "low" strictly below 40, "high" strictly above
 * 400, null for a genuine measurement (exactly 40 and exactly 400 included).
 * An explicit stored qualifier wins, because a source that said LOW stored the
 * boundary value rather than a measurement.
 */
export function glucoseReadingState(mgdl, qualifier = null) {
  const q = String(qualifier ?? "").trim().toLowerCase();
  if (q === "low") return "low";
  if (q === "high") return "high";
  if (mgdl == null || String(mgdl).trim() === '') return null;
  const n = Number(mgdl);
  if (!Number.isFinite(n)) return null;
  if (n < GLUCOSE_REPORTED_MIN) return "low";
  if (n > GLUCOSE_REPORTED_MAX) return "high";
  return null;
}

/**
 * Format a READING for display: "LOW", "HIGH", or the integer as today.
 * LOW and HIGH carry no numeral and no unit suffix.
 */
export function formatGlucoseReading(mgdl, qualifier = null) {
  const state = glucoseReadingState(mgdl, qualifier);
  if (state === "low") return "LOW";
  if (state === "high") return "HIGH";
  return mgdl == null || String(mgdl).trim() === '' ? '-' : formatGlucose(mgdl);
}

/**
 * LOW / HIGH / integer, always in mg/dL. For surfaces that print mg/dL only
 * (reports, exported documents) and must never carry a reading outside
 * Dexcom's reported band as a numeral.
 */
export function formatGlucoseReadingMgdl(mgdl, qualifier = null) {
  const state = glucoseReadingState(mgdl, qualifier);
  if (state === "low") return "LOW";
  if (state === "high") return "HIGH";
  const n = Number(mgdl);
  return Number.isFinite(n) ? String(Math.round(n)) : "—";
}

/** The unit that belongs beside a formatted reading ("" for LOW and HIGH). */
export function glucoseReadingUnit(mgdl, qualifier = null) {
  return glucoseReadingState(mgdl, qualifier) ? "" : glucoseUnitLabel();
}

/** Spoken form for assistive technology: "below 40", "above 400", "133 mg/dL". */
export function glucoseReadingSpoken(mgdl, qualifier = null) {
  const state = glucoseReadingState(mgdl, qualifier);
  if (state === "low") return `below ${GLUCOSE_REPORTED_MIN}`;
  if (state === "high") return `above ${GLUCOSE_REPORTED_MAX}`;
  return `${formatGlucose(mgdl)} ${glucoseUnitLabel()}`;
}

/**
 * Where a reading may be drawn: on the 40 and 400 lines, never past them.
 * Display geometry only — the stored value is untouched.
 */
export function glucosePlotValue(mgdl) {
  const n = Number(mgdl);
  if (!Number.isFinite(n)) return n;
  return Math.min(GLUCOSE_REPORTED_MAX, Math.max(GLUCOSE_REPORTED_MIN, n));
}

/** Unit label string for display: "mg/dL" or "mmol/L". */
export function glucoseUnitLabel() {
  return isMmolMode() ? "mmol/L" : "mg/dL";
}

/**
 * Delta unit word for copy: "points" in mg/dL mode, "mmol/L" in mmol/L mode.
 * Used in phrases like "Rose 40 points so far" → "Rose 2.2 mmol/L so far".
 */
export function glucoseDeltaUnit() {
  return isMmolMode() ? "mmol/L" : "points";
}

/**
 * Convert a display-unit value entered by the user to mg/dL for storage.
 *  - mg/dL mode: returns the integer value as-is.
 *  - mmol/L mode: returns value × 18, rounded to the nearest integer.
 * Returns null for invalid input.
 */
export function parseGlucoseInput(displayValue) {
  const n = Number(displayValue);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (!isMmolMode()) return Math.round(n);
  return Math.round(n * 18);
}

/**
 * Highest glucose value the entry screens accept, stated once in mg/dL.
 * 600 mg/dL reads as 33.3 mmol/L, and it is converted by the same helper as
 * every other displayed value so the ceiling can never drift from the unit.
 */
export const GLUCOSE_MAX_MGDL = 600;

/** That ceiling, expressed in whichever unit is currently displayed. */
export function glucoseInputMax() {
  return isMmolMode() ? Number(formatGlucose(GLUCOSE_MAX_MGDL)) : GLUCOSE_MAX_MGDL;
}

/** Hook helper: subscribe to glucose-units-updated events.
 *  Returns a cleanup function. */
export function onGlucoseUnitsChange(callback) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener("storage", handler);
  };
}