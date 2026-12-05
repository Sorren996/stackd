// The carbs-and-insulin band beneath the meal-review window graph.
//
// Every series here comes from the same curves a meal's own card draws
// (generateCarbCurve for absorption, generateActivityCurve for insulin), so the
// window row and the meal cards can never disagree about shape or timing.
import { generateCarbCurve, getCarbAbsorptionAt } from '@/lib/carbAbsorption';
import { generateActivityCurve, isBasalInsulinType } from '@/lib/insulinPharmacology';

/** Per-meal line colours, assigned in this order. */
export const MEAL_COLORS = ['#AF751B', '#5B6550', '#8C4A28', '#8A7AAA'];
export const INSULIN_COLOR = '#C97A4F';
/** Beyond this many meals only the aggregate wash is drawn. */
export const MAX_MEAL_LINES = 4;
/** The glucose plot's own left and right inset — both rows use it, so they align. */
export const WINDOW_INSET = 6;

const STEP_MS = 3 * 60000;

// Words a person would drop from a meal name: "thin crust pizza" → "pizza".
const NAME_NOISE = /\b(thin|thick|crust|stuffed|deep|pan|hand|tossed|large|medium|small|regular|homemade|fresh|slice|slices|piece|pieces|serving|servings|cup|bowl|plate)\b/gi;

/** The food itself, without the words that describe how it was made or sized. */
export function shortenMealName(name) {
  const raw = String(name || '').trim();
  const cleaned = raw.replace(NAME_NOISE, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || raw;
}

/** The shared time-to-x mapping: identical to the glucose plot's. */
export function plotX(time, width, from, to) {
  return WINDOW_INSET + (width - 2 * WINDOW_INSET) * (time - from) / Math.max(1, to - from);
}

// A curve's own value at an arbitrary time, 0 outside its own span.
function valueAt(curve, time, field) {
  const n = curve.length;
  if (!n || time < curve[0].time || time > curve[n - 1].time) return 0;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid].time <= time) lo = mid; else hi = mid;
  }
  const a = curve[lo], b = curve[hi], span = b.time - a.time;
  return span > 0 ? a[field] + (b[field] - a[field]) * ((time - a.time) / span) : a[field];
}

const clampPct = (part, whole) => (whole > 0 ? Math.max(0, Math.min(100, Math.round((part / whole) * 100))) : null);

// A curve begins at its own event: nothing is drawn before it, not even a flat
// run along the baseline.
function trimToStart(series, start) {
  if (!Number.isFinite(start)) return [];
  const kept = series.filter((point) => point.t >= start);
  if (kept.length && kept[0].t > start) kept.unshift({ t: start, v: 0 });
  return kept;
}

/**
 * Builds every series the window band needs for one review window.
 * Returns null when there is no window to draw.
 */
export function buildWindowBalance({ entries = [], doses = [], from, to, now }) {
  const end = Math.min(Number.isFinite(now) ? now : to, to);
  if (!Number.isFinite(from) || !Number.isFinite(end) || end <= from) return null;

  // One line per meal: a meal group's foods summed on their own timeline.
  const meals = [];
  entries.forEach((entry, index) => {
    const details = entry?.insight?.details || {};
    const group = details.mealGroup?.carbEntries?.length ? details.mealGroup.carbEntries : [details.meal].filter(Boolean);
    const foods = group.filter((food) => Number.isFinite(food?.carbs) && food.carbs > 0 && Number.isFinite(Date.parse(food?.consumed_at)));
    if (!foods.length) return;
    const curves = foods.map((food) => generateCarbCurve(food)).filter((curve) => curve.length);
    if (!curves.length) return;
    meals.push({
      id: String(entry?.id || index),
      time: Math.min(...foods.map((food) => Date.parse(food.consumed_at))),
      name: shortenMealName(foods[0].food_name || entry?.name),
      foods,
      curves,
    });
  });
  meals.sort((a, b) => a.time - b.time);
  meals.forEach((meal, index) => { meal.color = MEAL_COLORS[index % MEAL_COLORS.length]; });

  // Bolus activity only, and only doses that have already started: a dose
  // logged after the playhead cannot have anything left to act.
  const insulinDoses = doses
    .filter((dose) => !isBasalInsulinType(dose?.insulin_type))
    .map((dose) => ({ units: Number(dose?.units) || 0, curve: generateActivityCurve(dose, 3) }))
    .filter((dose) => dose.units > 0 && dose.curve.length && dose.curve[0].time <= end);

  insulinDoses.sort((a, b) => a.curve[0].time - b.curve[0].time);

  // The whole domain, not just up to now: each curve keeps running to the end
  // of its own action. `end` is always a sample, so the solid-to-forecast split
  // lands exactly on the now column.
  const times = [];
  for (let t = from; t < end; t += STEP_MS) times.push(t);
  times.push(end);
  for (let t = end + STEP_MS; t < to; t += STEP_MS) times.push(t);
  if (times[times.length - 1] !== to) times.push(to);

  const series = (curves, field) => times.map((t) => ({ t, v: curves.reduce((total, curve) => total + valueAt(curve, t, field), 0) }));

  // The raw per-meal series first, then the wash as their exact sum on the
  // same grid. Every carb series is later divided by one shared maximum (the
  // wash's peak), so the wash edge always meets the top of the stack.
  meals.forEach((meal) => { meal.raw = series(meal.curves, 'absorptionRateGPerMin'); });
  const rawAggregate = times.map((t, index) => ({ t, v: meals.reduce((total, meal) => total + meal.raw[index].v, 0) }));
  const rawInsulin = series(insulinDoses.map((dose) => dose.curve), 'activityUnitsPerMinute');

  meals.forEach((meal) => { meal.start = Math.max(from, meal.time); meal.series = trimToStart(meal.raw, meal.start); });
  const aggregate = trimToStart(rawAggregate, meals.length ? Math.min(...meals.map((meal) => meal.start)) : null);
  const insulinStart = insulinDoses.length ? Math.max(from, insulinDoses[0].curve[0].time) : null;
  const insulin = trimToStart(rawInsulin, insulinStart);

  const carbsTotal = meals.reduce((total, meal) => total + meal.foods.reduce((sum, food) => sum + food.carbs, 0), 0);
  const carbsLeft = meals.reduce((total, meal) => total + meal.foods.reduce((sum, food) => sum + getCarbAbsorptionAt(food, end).remainingGrams, 0), 0);
  const unitsTotal = insulinDoses.reduce((total, dose) => total + dose.units, 0);
  const unitsLeft = insulinDoses.reduce((total, dose) => total + valueAt(dose.curve, end, 'activeUnits'), 0);

  return {
    from,
    to,
    end,
    meals,
    aggregate,
    insulin,
    showMealLines: meals.length <= MAX_MEAL_LINES,
    mealTicks: meals.map((meal) => ({ t: meal.time, color: meal.color })),
    doseTicks: insulinDoses.map((dose) => ({ t: dose.curve[0].time })),
    carbsRemainingPct: clampPct(carbsLeft, carbsTotal),
    insulinRemainingPct: clampPct(unitsLeft, unitsTotal),
    keyEntries: [
      ...meals.slice(0, MAX_MEAL_LINES).map((meal) => ({ key: meal.id, color: meal.color, t: meal.time, name: meal.name })),
      ...(unitsTotal > 0 ? [{ key: 'insulin', color: INSULIN_COLOR, t: insulinDoses[0].curve[0].time, name: 'insulin' }] : []),
    ].sort((a, b) => a.t - b.t),
  };
}