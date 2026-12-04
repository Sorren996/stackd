import { normalizeInputs, projectionEvidenceReason, FORECAST_HORIZON_MIN } from '@/lib/insightEngine';

export default function availableProjection(saved, readings, meals, doses, settings, now) {
  if (!settings || readings.length < 3) return null;
  const snapshot = normalizeInputs(readings, meals, doses, settings, now);
  if (projectionEvidenceReason(snapshot)) return null;
  const { anchor, activeMeals, activeRescueCarbs, activeDoses } = snapshot;
  if (saved?.trajectory?.some(point => {
    const time = typeof point.time === 'number' ? point.time : Date.parse(point.time);
    return time > anchor.time && point.value != null && Number.isFinite(Number(point.value));
  })) return saved;
  if (!activeMeals.length && !activeRescueCarbs.length && !activeDoses.length) return null;

  // A persistence estimate, not a prediction of what the meals or doses will do.
  const horizon = FORECAST_HORIZON_MIN;
  return {
    anchor_time: new Date(anchor.time).toISOString(),
    horizon_minutes: horizon,
    trajectory: Array.from({ length: horizon / 5 + 1 }, (_, index) => {
      const minute = index * 5;
      const width = Math.round(7 * Math.sqrt(minute));
      return { time: anchor.time + minute * 60000, min_offset: minute,
        value: anchor.value, lower: anchor.value - width, upper: anchor.value + width, fallback: true };
    }),
    fallback: true,
  };
}