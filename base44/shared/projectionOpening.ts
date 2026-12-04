// Short-lived residual only: insulin/carbs keep their independent shapes.
export const MOMENTUM_TAU = 40;
export const MAX_RATE = 4.5;
export const clampRate = rate => Math.max(-MAX_RATE, Math.min(MAX_RATE, rate));
export function projectionOpening({ readings, anchorTime, velocity, activeUnits, activeCarbs = 0, insulinRate, mechanism, previous }) {
  const recent = readings.filter(r => r.time <= anchorTime && r.time >= anchorTime - 15 * 60000 && r.source !== 'manual' && r.source !== 'system');
  const last = recent.slice(-3);
  const signs = last.slice(1).map((r,i) => Math.sign(r.value-last[i].value));
  const confirmedSign = signs.length === 2 && signs[0] === signs[1] ? signs[0] : null;
  const priorSign = previous?.acceptedSign ?? Math.sign(previous?.measuredVelocity || 0);
  let measured = velocity ?? 0;
  const heldSign = priorSign !== 0 && Math.sign(measured) !== 0 && Math.sign(measured) !== priorSign && confirmedSign !== Math.sign(measured);
  if (heldSign) measured = 0; // Hold neutral, never invent an opposite trend.
  const carbRate = mechanism + insulinRate;
  const residual = measured === 0 ? 0 : Math.sign(measured) * Math.max(0, Math.sign(measured) * (measured - mechanism));
  const displacementLimit = MOMENTUM_TAU * Math.min(3, Math.abs(measured) + Math.min(1, activeCarbs / 40));
  const cap = activeUnits > 3 && carbRate <= 0.5 ? Math.min(displacementLimit / MOMENTUM_TAU, insulinRate * 0.35) : displacementLimit / MOMENTUM_TAU;
  let momentum = Math.max(-cap, Math.min(cap, residual));
  const supportedRise = measured > 0 && carbRate > 0.5 && !heldSign;
  const carryMinutes = supportedRise && momentum > 0 ? Math.min(20, Math.max(0, displacementLimit / momentum - MOMENTUM_TAU)) : 0;
  const damped = activeUnits === 0 && mechanism === 0 && measured <= -1.5;
  if (damped) momentum *= 0.35;
  const rawOpening = clampRate(mechanism + momentum);
  const priorRate = previous?.openingRate;
  const stableOpening = Number.isFinite(priorRate) ? Math.max(priorRate-0.8, Math.min(priorRate+0.8,rawOpening)) : rawOpening;
  // A separately audited smoothing offset, not hidden in the insulin term.
  const stabilityOffset = clampRate(supportedRise ? Math.max(0.01, stableOpening) : stableOpening) - (mechanism + momentum);
  return { momentum, damped, cap, heldSign, confirmedSign, acceptedSign: heldSign ? priorSign : Math.sign(measured), stabilityOffset,
    openingRate: clampRate(mechanism+momentum+stabilityOffset), activeUnits, carryMinutes,
    displacementLimit: Math.max(displacementLimit, Math.abs(momentum)*MOMENTUM_TAU), stabilityLimited: Math.abs(stabilityOffset)>0.000001 };
}