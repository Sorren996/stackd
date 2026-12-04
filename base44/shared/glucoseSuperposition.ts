// Stackd Insight Engine — Glucose Superposition Model (shape engine)
//
// Backend (Deno) copy of src/lib/insightEngine/superposition.js. Both copies
// are deliberately small, pure, and identical in behaviour: the backend owns
// the stored projection, the frontend copy is what the tests exercise.
//
// WHAT THIS REPLACES.
// The previous engine extrapolated the recent sensor trend as a decaying
// "momentum" term and then multiplied the whole net rate by one learned
// factor. Against its own stored evaluations that produced sign-flipping
// errors inside a single hour (-59, -54, -39, -53, +7, +54, +93) and a hump
// height that tracked the slope of the last two readings (r = 0.91) while
// insulin per gram of carbohydrate stayed constant.
//
// WHAT THIS IS.
// Superposition on a shared 5-minute grid:
//
//   glucose(t) = anchor + ∫ [ carbs(t) − insulin(t) + momentum(t) ] dt
//
//   carbs(t)    = Σ grams × carbSensitivity × absorption_fraction(t − mealTime)
//   rescues(t)  = Σ grams × carbSensitivity × rescue_fraction(t − rescueTime)
//   insulin(t)  = Σ units × ISF × action_fraction(t − doseTime)
//   momentum(t) = bounded measured offset × exp(−t / 12 min).
//
// Insulin timings come from the product registry, without dose-size peak shifts.
// Momentum is a small offset, never a residual that cancels the insulin shape.
// Its total displacement is about 20 mg/dL at most. Consecutive records supply
// an immutable previous opening for sign confirmation and a ±0.8 rate guard.
//
// Both fractions are ACTIVITY RATES normalised so their area over the whole
// action equals 1: a dose always delivers exactly units × ISF mg/dL of
// lowering in total, and a meal exactly grams × carbSensitivity mg/dL of rise.
// The shapes only decide WHEN.
//
// REFERENCE FIGURES (cited so the shape is auditable; never claimed in copy):
//   Rapid-acting analogs (aspart, lispro, glulisine): onset 10–20 min, peak
//   60–90 min, duration 3–5 h at usual doses. Faster analogs act earlier
//   (faster-aspart onset ~5–10 min, peak ~55–60 min; lispro-aabc peak ~50 min).
//   Regular human insulin: onset ~30 min, peak 90–120 min, duration 6–8 h.
//   Dose-dependence: as the dose grows the peak moves later (toward
//   105–120 min) and duration lengthens toward ~6 h, because depot absorption
//   becomes rate-limiting at larger volumes. (Standard product-labelling
//   time-action descriptions for insulin aspart / lispro, and the rapid-acting
//   analog action curves reproduced by open-source AID systems.)
//   Carbohydrate: appearance peaks 45–90 min after a mixed meal, earlier for
//   high-glycaemic carbohydrate, and a high-fat / protein meal keeps delivering
//   glucose 3–5 h later.
//
// SAFETY: informational wellness estimate only. Never recommends, prescribes
// or calculates a dose. No accuracy claim is made anywhere in the app.
// Self-contained (no base44:runtime, no npm: imports).

import { measureVelocity, VELOCITY_MAX_MGDL_PER_MIN } from "./measuredVelocity.ts";
import projectionInsulinProfile from './projectionInsulinProfiles.ts';
import { projectionOpening, MOMENTUM_TAU, clampRate } from './projectionOpening.ts';

export const SUPERPOSITION_MODEL_VERSION = "2.4.0-residual-momentum";

export const GRID_MIN = 5;
const MINUTE_MS = 60 * 1000;

interface InsulinShape {
  family: string;
  onsetMin: number;
  peakMin: number;
  durationMin: number;
  shapeExp: number;
}

interface CarbShape {
  onsetMin?: number;
  firstPeakMin: number;
  durationMin: number;
  secondPeakMin: number | null;
  blend: number;
  secondShapeExp: number;
  shapeExp: number;
}

const INSULIN_SHAPE_EXP = 2.2;

const BASAL_HINTS = [
  "lantus", "levemir", "tresiba", "toujeo", "basaglar", "semglee", "rezvoglar",
  "nph", "novolin n", "humulin n", "degludec", "detemir", "glargine", "icodec", "awiqli",
];

export function isBasalInsulinType(insulinType: string): boolean {
  const lower = String(insulinType || "").toLowerCase();
  return BASAL_HINTS.some((h) => lower.includes(h));
}


export function insulinShapeFor(units: number, insulinType?: string): InsulinShape {
  const profile = projectionInsulinProfile(insulinType);
  return { family: profile.family, onsetMin: profile.onset, peakMin: profile.peak,
    durationMin: profile.duration, shapeExp: INSULIN_SHAPE_EXP };
}

const aucCache = new Map<string, number>();

function gammaRate(t: number, peakMin: number, shapeExp: number): number {
  if (!(t > 0) || !(peakMin > 0)) return 0;
  const ratio = t / peakMin;
  if (ratio > 12) return 0;
  return Math.pow(ratio, shapeExp) * Math.exp(shapeExp * (1 - ratio));
}

function gammaAuc(peakMin: number, durationMin: number, shapeExp: number): number {
  const key = `${peakMin}|${durationMin}|${shapeExp}`;
  const cached = aucCache.get(key);
  if (cached != null) return cached;
  let area = 0;
  const step = 1;
  for (let t = 0; t < durationMin; t += step) {
    area += ((gammaRate(t, peakMin, shapeExp) + gammaRate(t + step, peakMin, shapeExp)) / 2) * step;
  }
  aucCache.set(key, area);
  return area;
}

export function insulinActivityRate(minSinceDose: number, shape: InsulinShape): number {
  if (!(minSinceDose > 0) || !shape) return 0;
  if (minSinceDose >= shape.durationMin) return 0;
  const area = gammaAuc(shape.peakMin - shape.onsetMin, shape.durationMin - shape.onsetMin, shape.shapeExp);
  if (!(area > 0)) return 0;
  return gammaRate(minSinceDose - shape.onsetMin, shape.peakMin - shape.onsetMin, shape.shapeExp) / area;
}

export function insulinActionFraction(minSinceDose: number, shape: InsulinShape): number {
  if (!(minSinceDose > 0) || !shape) return 0;
  if (minSinceDose >= shape.durationMin) return 1;
  const area = gammaAuc(shape.peakMin - shape.onsetMin, shape.durationMin - shape.onsetMin, shape.shapeExp);
  if (!(area > 0)) return 0;
  let delivered = 0;
  const step = 1;
  const cap = Math.min(minSinceDose, shape.durationMin);
  for (let t = 0; t < cap; t += step) {
    delivered += ((gammaRate(t - shape.onsetMin, shape.peakMin - shape.onsetMin, shape.shapeExp) + gammaRate(t + step - shape.onsetMin, shape.peakMin - shape.onsetMin, shape.shapeExp)) / 2) * step;
  }
  return Math.max(0, Math.min(1, delivered / area));
}

const CARB_SHAPES = {
  fast: { onsetMin: 5, firstPeakMin: 20, durationMin: 75, secondPeakMin: null, blend: 0, secondShapeExp: 2.2 },
  mixed: { onsetMin: 10, firstPeakMin: 55, durationMin: 210, secondPeakMin: null, blend: 0, secondShapeExp: 2.2 },
  high_fat: { onsetMin: 10, firstPeakMin: 55, durationMin: 300, secondPeakMin: 150, blend: 0.15, secondShapeExp: 2.0 },
};

export function carbShapeFor(speedClass?: string, speedFactor?: number | null): CarbShape {
  const base = CARB_SHAPES[String(speedClass || 'mixed')] || CARB_SHAPES.mixed;
  // Contextual evidence replaces the old unvalidated global timing multiplier.
  return { ...base, shapeExp: 3.0 };
}

function carbRateRaw(t: number, shape: CarbShape): number {
  const onset = shape.onsetMin || 0;
  if (t <= onset || t >= shape.durationMin) return 0;
  const single = gammaRate(t - onset, shape.firstPeakMin - onset, shape.shapeExp);
  if (!shape.secondPeakMin || !(shape.blend > 0)) return single;
  const second = gammaRate(t - onset, shape.secondPeakMin - onset, shape.secondShapeExp);
  return single * (1 - shape.blend) + second * shape.blend;
}

function carbAuc(shape: CarbShape): number {
  const key = `carb|${shape.onsetMin || 0}|${shape.firstPeakMin}|${shape.durationMin}|${shape.secondPeakMin}|${shape.blend}|${shape.shapeExp}|${shape.secondShapeExp}`;
  const cached = aucCache.get(key);
  if (cached != null) return cached;
  let area = 0;
  const step = 1;
  for (let t = 0; t < shape.durationMin; t += step) {
    area += ((carbRateRaw(t, shape) + carbRateRaw(t + step, shape)) / 2) * step;
  }
  aucCache.set(key, area);
  return area;
}

export function carbAbsorptionRate(minSinceMeal: number, shape: CarbShape): number {
  if (!(minSinceMeal > 0) || !shape) return 0;
  if (minSinceMeal >= shape.durationMin) return 0;
  const area = carbAuc(shape);
  if (!(area > 0)) return 0;
  return carbRateRaw(minSinceMeal, shape) / area;
}

export function carbAbsorptionFraction(minSinceMeal: number, shape: CarbShape): number {
  if (!(minSinceMeal > 0) || !shape) return 0;
  if (minSinceMeal >= shape.durationMin) return 1;
  const area = carbAuc(shape);
  if (!(area > 0)) return 0;
  let delivered = 0;
  const step = 1;
  const cap = Math.min(minSinceMeal, shape.durationMin);
  for (let t = 0; t < cap; t += step) {
    delivered += ((carbRateRaw(t, shape) + carbRateRaw(t + step, shape)) / 2) * step;
  }
  return Math.max(0, Math.min(1, delivered / area));
}

// ── Rescue carbohydrate shape ──────────────────────────────────────────────
// A rescue carbohydrate (glucose tabs, juice, a fizzy drink) is not a meal. It
// starts acting within 10–15 minutes, peaks at 20–30, and is essentially spent
// by 45–60. It therefore gets its own term with its own shape, so it can never
// inherit a meal's high-fat tail, and the mass it contributes is exactly the
// grams logged for the rescue — never a share of some larger meal.
export const RESCUE_PEAK_MIN = 20;
export const RESCUE_DURATION_MIN = 75;

export function rescueShapeFor(speedFactor?: number | null): CarbShape {
  const s = Number.isFinite(Number(speedFactor)) && Number(speedFactor) > 0
    ? Math.max(0.75, Math.min(1.35, Number(speedFactor)))
    : 1;
  return {
    onsetMin: 5,
    firstPeakMin: Math.max(15, Math.min(35, RESCUE_PEAK_MIN * s)),
    durationMin: Math.max(45, Math.min(75, RESCUE_DURATION_MIN * s)),
    secondPeakMin: null,
    blend: 0,
    secondShapeExp: 1,
    shapeExp: 2.0,
  };
}

// Absorption rate (fraction of the rescue's grams per minute), area = 1.
export function rescueAbsorptionRate(minSinceRescue: number, shape: CarbShape): number {
  return carbAbsorptionRate(minSinceRescue, shape);
}

export const MOMENTUM_TAU_MIN = MOMENTUM_TAU;
export const MAX_MOMENTUM_MGDL_PER_MIN = VELOCITY_MAX_MGDL_PER_MIN;
export const UNEXPLAINED_FALL_RATE = -1.5;
export const UNEXPLAINED_FALL_SCALE = 0.35;

export function momentumRate(minOffset: number, startRateMgDlPerMin: number): number {
  if (!(minOffset >= 0) || !startRateMgDlPerMin) return 0;
  return startRateMgDlPerMin * Math.exp(-minOffset / MOMENTUM_TAU_MIN);
}

function clampMomentum(rate: number): number {
  return Math.max(-MAX_MOMENTUM_MGDL_PER_MIN, Math.min(MAX_MOMENTUM_MGDL_PER_MIN, rate));
}

// The curve begins at the reading itself. An earlier version nudged the start
// by a few points (a lag correction), so the drawn line never touched the solid
// one and the forecast appeared to disagree with the value on screen. The
// anchor is the one value actually measured, so offset 0 IS that value.

export const GLUCOSE_FLOOR = 40;
export const GLUCOSE_CEILING = 400;

export interface SuperpositionInputs {
  anchorValue: number;
  anchorTime: number;
  readings?: Array<{ time: number; value: number }>;
  meals?: Array<{ id?: string; carbs: number; consumedAt: number; speedClass?: string; speedFactor?: number | null; shape?: CarbShape; amplitudeFactor?: number; source?: string; sampleCount?: number; learningWeight?: number; bucket?: string }>;
  /** Rescue carbs only. Their own mass and their own short curve. */
  rescues?: Array<{ grams: number; atTime: number; magnitude?: number; speedFactor?: number | null }>;
  doses?: Array<{ units: number; atTime: number; insulinType?: string }>;
  isf?: number | null;
  mgPerGram?: number | null;
  horizonMin?: number;
  stepMin?: number;
  previousProjection?: any;
}

export interface SuperpositionPoint {
  min_offset: number;
  time: number;
  value: number;
  rate: number;
  carbRate: number;
  rescueRate: number;
  insulinRate: number;
  momentumRate: number;
  stabilityRate: number;
}

export function projectSuperposition(inputs: SuperpositionInputs): {
  points: SuperpositionPoint[];
  diagnostics: any;
} {
  const {
    anchorValue,
    anchorTime,
    readings = [],
    meals = [],
    rescues = [],
    doses = [],
    isf,
    mgPerGram,
    horizonMin = 120,
    stepMin = GRID_MIN,
    previousProjection = null,
  } = inputs || ({} as SuperpositionInputs);

  const horizon = Math.max(5, Math.min(180, Number(horizonMin) || 120));
  const step = Math.max(1, Number(stepMin) || GRID_MIN);
  const anchor = Number(anchorValue);
  if (!Number.isFinite(anchor) || !Number.isFinite(Number(anchorTime))) {
    return { points: [], diagnostics: { reason: "no_anchor" } };
  }

  const insulinSensitivity = Number.isFinite(Number(isf)) && Number(isf) > 0 ? Number(isf) : null;
  const carbSensitivity = Number.isFinite(Number(mgPerGram)) && Number(mgPerGram) > 0 ? Number(mgPerGram) : null;

  const doseTerms = (doses || [])
    .filter((d) => d && Number(d.units) > 0 && Number.isFinite(Number(d.atTime)))
    .map((d) => ({
      units: Number(d.units),
      atTime: Number(d.atTime),
      shape: insulinShapeFor(d.units, d.insulinType),
    }));

  const mealTerms = (meals || [])
    .filter((m) => m && Number(m.carbs) > 0 && Number.isFinite(Number(m.consumedAt)))
    .map((m) => ({
      ...m,
      carbs: Number(m.carbs),
      consumedAt: Number(m.consumedAt),
      amplitudeFactor: Number(m.amplitudeFactor) > 0 ? Number(m.amplitudeFactor) : 1,
      shape: m.shape || carbShapeFor(m.speedClass || "mixed", m.speedFactor),
    }));

  // Rescue carbs are their own term: their own mass (exactly the grams logged)
  // and their own short curve, so a rescue can end and insulin can take over.
  const rescueTerms = (rescues || [])
    .filter((r) => r && Number(r.grams) > 0 && Number.isFinite(Number(r.atTime)))
    .map((r) => ({
      grams: Number(r.grams),
      atTime: Number(r.atTime),
      magnitude: Number.isFinite(Number(r.magnitude)) ? Math.max(0.7, Math.min(1.3, Number(r.magnitude))) : 1,
      shape: rescueShapeFor(r.speedFactor),
    }));

  const carbRateAt = (tMin: number): number => {
    if (carbSensitivity == null) return 0;
    let rate = 0;
    for (const m of mealTerms) {
      const elapsed = tMin - (m.consumedAt - anchorTime) / MINUTE_MS;
      rate += m.carbs * carbSensitivity * m.amplitudeFactor * carbAbsorptionRate(elapsed, m.shape);
    }
    return rate;
  };

  const rescueRateAt = (tMin: number): number => {
    if (carbSensitivity == null) return 0;
    let rate = 0;
    for (const r of rescueTerms) {
      const elapsed = tMin - (r.atTime - anchorTime) / MINUTE_MS;
      rate += r.grams * carbSensitivity * r.magnitude * rescueAbsorptionRate(elapsed, r.shape);
    }
    return rate;
  };

  const insulinRateAt = (tMin: number): number => {
    if (insulinSensitivity == null) return 0;
    let rate = 0;
    for (const d of doseTerms) {
      const elapsed = tMin - (d.atTime - anchorTime) / MINUTE_MS;
      rate += d.units * insulinSensitivity * insulinActivityRate(elapsed, d.shape);
    }
    return rate;
  };

  const mechanisticRateAtAnchor = carbRateAt(0) + rescueRateAt(0) - insulinRateAt(0);

  const measured = measureVelocity(readings as any[], anchorTime);
  const measuredVelocity = measured.velocity;
  const activeUnits = doseTerms.reduce((sum, d) => sum + d.units * (1 - insulinActionFraction((anchorTime-d.atTime)/MINUTE_MS,d.shape)),0);
  const activeCarbs = mealTerms.reduce((sum,m)=>sum+m.carbs*(1-carbAbsorptionFraction((anchorTime-m.consumedAt)/MINUTE_MS,m.shape)),0) + rescueTerms.reduce((sum,r)=>sum+r.grams*(1-carbAbsorptionFraction((anchorTime-r.atTime)/MINUTE_MS,r.shape)),0);
  const opening = projectionOpening({ readings, anchorTime, velocity: measuredVelocity, activeCarbs,
    activeUnits, insulinRate: insulinRateAt(0), mechanism: mechanisticRateAtAnchor, previous: previousProjection });
  const momentumStart = opening.momentum;
  const momentumDamped = opening.damped;
  const openingRate = opening.openingRate;

  // Offset 0 is the reading itself — the same number the solid line ends on.
  let value = anchor;

  const points: SuperpositionPoint[] = [];
  let previousRate = 0;
  for (let offset = 0; offset <= horizon; offset += step) {
    const carbRate = carbRateAt(offset);
    const rescueRate = rescueRateAt(offset);
    const insulinRate = insulinRateAt(offset);
    const momentum = momentumRate(Math.max(0, offset - opening.carryMinutes), momentumStart);
    const stabilityRate = opening.stabilityOffset * Math.exp(-offset / 12);
    const rate = clampRate(carbRate + rescueRate - insulinRate + momentum + stabilityRate);

    // Trapezoid across the step, so a segment's slope is the average of the two
    // endpoints and the first point is the anchor exactly, never a step past it.
    if (offset > 0) value += ((previousRate + rate) / 2) * step;
    previousRate = rate;
    value = Math.max(GLUCOSE_FLOOR, Math.min(GLUCOSE_CEILING, value));

    points.push({
      min_offset: offset,
      time: (Number(anchorTime) || 0) + offset * MINUTE_MS,
      value: offset === 0 ? anchor : Math.round(value),
      rate: Math.round(rate * 1000) / 1000,
      carbRate,
      rescueRate,
      insulinRate,
      momentumRate: momentum,
      stabilityRate,
    });
  }

  return {
    points,
    diagnostics: {
      version: SUPERPOSITION_MODEL_VERSION,
      lowCrossingMinutes: anchor >= 70 ? points.find(p => p.min_offset > 0 && p.value < 70)?.min_offset ?? null : null,
      lagCorrection: 0,
      carbSensitivity,
      carbRateAtAnchor: carbRateAt(0) + rescueRateAt(0),
      activeCarbs: mealTerms.reduce((sum,m)=>sum+m.carbs*(1-carbAbsorptionFraction((anchorTime-m.consumedAt)/MINUTE_MS,m.shape)),0) + rescueTerms.reduce((sum,r)=>sum+r.grams*(1-carbAbsorptionFraction((anchorTime-r.atTime)/MINUTE_MS,r.shape)),0),
      activeRescueCarbs: rescueTerms.reduce((sum,r)=>sum+r.grams*(1-carbAbsorptionFraction((anchorTime-r.atTime)/MINUTE_MS,r.shape)),0),
      activeInsulinUnits: activeUnits,
      mealComponents: mealTerms.map(m=>({id:m.id,carbs:m.carbs,onset:m.shape.onsetMin||0,peak:m.shape.firstPeakMin,duration:m.shape.durationMin,amplitude:m.carbs*(carbSensitivity||0)*m.amplitudeFactor,source:m.source||'theoretical',sample_count:m.sampleCount||0,learning_weight:m.learningWeight||0,bucket:m.bucket,kind:'meal'})).concat(rescueTerms.map(r=>({carbs:r.grams,onset:r.shape.onsetMin||0,peak:r.shape.firstPeakMin,duration:r.shape.durationMin,amplitude:r.grams*(carbSensitivity||0)*r.magnitude,source:'theoretical',kind:'rescue'}))),
      insulinSensitivity,
      rateAtAnchor: Math.round(mechanisticRateAtAnchor * 1000) / 1000,
      splitRates: points.map(p => ({ min_offset: p.min_offset, insulin: -p.insulinRate, carbs: p.carbRate, rescue: p.rescueRate, momentum: p.momentumRate, stability: p.stabilityRate, total: p.rate })),
      momentum: {
        ...opening,
        measuredVelocity,
        appliedStart: Math.round(momentumStart * 1000) / 1000,
        openingRate: Math.round(openingRate * 1000) / 1000,
        mechanisticRateAtAnchor: Math.round(mechanisticRateAtAnchor * 1000) / 1000,
        tauMin: MOMENTUM_TAU_MIN,
        cap: opening.cap,
        measuredVelocityCap: MAX_MOMENTUM_MGDL_PER_MIN,
        summedRateCap: 4.5,
        damped: momentumDamped,
        method: measured.method,
        sampleCount: measured.sampleCount,
        spanMin: measured.spanMin,
        unusableReason: measured.reason,
      },
      doseTerms: doseTerms.map((d) => ({
        units: d.units,
        onsetMin: d.shape.onsetMin,
        peakMin: d.shape.peakMin,
        durationMin: d.shape.durationMin,
        family: d.shape.family,
      })),
      mealTerms: mealTerms.map((m) => ({
        carbs: m.carbs,
        peakMin: Math.round(m.shape.firstPeakMin),
        durationMin: Math.round(m.shape.durationMin),
      })),
      rescueTerms: rescueTerms.map((r) => ({
        grams: r.grams,
        peakMin: Math.round(r.shape.firstPeakMin),
        durationMin: Math.round(r.shape.durationMin),
      })),
    },
  };
}