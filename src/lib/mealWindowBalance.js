// The shared review window's carbs-versus-insulin picture.
//
// Every meal's own absorption curve and every dose's own activity curve are
// summed on one clock, using the same helpers the per-meal card draws with —
// nothing new is modelled here, the existing curves are only added up and put
// on a shared scale. Each event contributes from its own timestamp and is zero
// before it, so a dose logged ahead of a meal starts its curve first.
//
// Pure function, no React — directly testable.

import { generateCarbCurve } from '@/lib/carbAbsorption';
import { generateActivityCurve } from '@/lib/insulinPharmacology';

const MINUTE = 60000;
const STEP_MIN = 1;

// Rate at one instant, read from an existing curve and zero outside its span.
function rateAt(curve, t, field) {
  if (!curve.length || t < curve[0].time || t > curve[curve.length - 1].time) return 0;
  const index = curve.findIndex((p) => p.time >= t);
  const next = curve[index];
  const prev = curve[index - 1];
  if (!prev) return Number(next[field]) || 0;
  const span = next.time - prev.time;
  const ratio = span > 0 ? (t - prev.time) / span : 0;
  const a = Number(prev[field]) || 0;
  const b = Number(next[field]) || 0;
  return a + (b - a) * ratio;
}

const endsAt = (curve) => curve[curve.length - 1].time;

export function buildWindowBalance({ carbEntries = [], doses = [], from, to }) {
  const start = Number(from);
  const end = Number(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;

  const meals = (Array.isArray(carbEntries) ? carbEntries : [])
    .filter((entry) => entry && Number.isFinite(Number(entry.carbs)) && Number(entry.carbs) > 0
      && Number.isFinite(Date.parse(entry.consumed_at)))
    .map((entry) => ({
      time: Date.parse(entry.consumed_at),
      // The same call the per-meal card makes when no learned timing applies:
      // the meal's own speed class shapes its curve, nothing is re-timed.
      curve: generateCarbCurve({
        ...entry,
        carbs: Number(entry.carbs),
        is_custom: false,
        absorption_profile: entry.absorption_profile || 'medium',
      }, { speedFactor: 1 }),
    }))
    .filter((meal) => meal.curve.length && meal.time <= end && endsAt(meal.curve) > start);

  const shots = (Array.isArray(doses) ? doses : [])
    .map((dose) => ({
      time: Date.parse(dose?.administered_at || dose?.created_at || dose?.created_date),
      curve: generateActivityCurve(dose, 3),
    }))
    .filter((dose) => Number.isFinite(dose.time) && dose.curve.length
      && dose.time <= end && endsAt(dose.curve) > start);

  const hasCarbs = meals.length > 0;
  const hasInsulin = shots.length > 0;
  if (!hasCarbs && !hasInsulin) return null;

  const stepMs = STEP_MIN * MINUTE;
  const times = [];
  for (let t = start; t <= end; t += stepMs) times.push(t);

  const raw = times.map((t) => ({
    t,
    carbs: meals.reduce((sum, meal) => sum + rateAt(meal.curve, t, 'absorptionRateGPerMin'), 0),
    insulin: shots.reduce((sum, dose) => sum + rateAt(dose.curve, t, 'activityUnitsPerMinute'), 0),
  }));

  // Each series is divided by its own total, then both are scaled by the
  // larger of the two maxima, so the two lines share one honest axis.
  const carbTotal = raw.reduce((sum, p) => sum + p.carbs, 0) * STEP_MIN;
  const insulinTotal = raw.reduce((sum, p) => sum + p.insulin, 0) * STEP_MIN;
  const normalised = raw.map((p) => ({
    t: p.t,
    carbs: carbTotal > 0 ? p.carbs / carbTotal : 0,
    insulin: insulinTotal > 0 ? p.insulin / insulinTotal : 0,
  }));
  const peakOf = (key) => normalised.reduce((max, p) => Math.max(max, p[key]), 0);
  const scale = Math.max(peakOf('carbs'), peakOf('insulin'));
  if (!(scale > 0)) return null;
  const points = normalised.map((p) => ({ t: p.t, carbs: p.carbs / scale, insulin: p.insulin / scale }));

  // The first carb peak, then the first time after it that carbs falls to
  // insulin or below.
  let peakIndex = -1;
  if (hasCarbs) {
    let best = -1;
    points.forEach((p, index) => { if (p.carbs > best) { best = p.carbs; peakIndex = index; } });
  }

  let crossing = null;
  if (hasCarbs && hasInsulin && peakIndex >= 0) {
    for (let index = Math.max(1, peakIndex + 1); index < points.length; index += 1) {
      const prev = points[index - 1];
      const next = points[index];
      const prevGap = prev.carbs - prev.insulin;
      const nextGap = next.carbs - next.insulin;
      if (nextGap > 0) continue;
      const span = prevGap - nextGap;
      const ratio = span > 0 ? Math.max(0, Math.min(1, prevGap / span)) : 1;
      const value = prev.carbs + (next.carbs - prev.carbs) * ratio;
      // Two curves that have both run out are not a crossing, they are simply
      // finished: below half a percent of the taller peak the lines are on the
      // baseline, so nothing is marked there.
      if (!(value > 0.005)) continue;
      crossing = { index, t: prev.t + (next.t - prev.t) * ratio, value };
      break;
    }
  }

  // The amber wash only marks the stretch where carbs is ahead, and it ends at
  // the crossing — so it exists only when that crossing is inside the window.
  let fillFrom = -1;
  if (crossing) {
    fillFrom = points.findIndex((p) => p.carbs > p.insulin);
    if (fillFrom < 0 || fillFrom >= crossing.index) fillFrom = -1;
  }

  const inWindow = (t) => t >= start && t <= end;

  return {
    start,
    end,
    points,
    hasCarbs,
    hasInsulin,
    peakIndex,
    crossing,
    fillFrom,
    fillTo: crossing ? crossing.index : -1,
    mealTimes: meals.map((meal) => meal.time).filter(inWindow),
    doseTimes: shots.map((dose) => dose.time).filter(inWindow),
  };
}