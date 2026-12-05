import { monotoneXPath } from '@/lib/monotonePath';
import { INSULIN_COLOR, plotX } from '@/lib/mealWindowBalance';

// The band beneath the glucose plot. It shares the plot's time domain and its
// 6px insets, so every curve sits directly under the moment it belongs to.
const HEIGHT = 56, BASELINE = 46, TOP = 6, CARD = '#FDF9F2', TICK_GAP = 10;

export default function WindowBalanceRow({ balance, width }) {
  const { from, to, meals, aggregate, insulin, showMealLines, mealTicks, doseTicks } = balance;
  const x = (time) => plotX(time, width, from, to);

  // One shared carb scale: every per-meal line and the wash are divided by the
  // wash's own peak, so the wash edge meets the top of the stack exactly.
  const carbMax = Math.max(...aggregate.map((point) => point.v), 1e-6);
  const insulinMax = Math.max(...insulin.map((point) => point.v), 1e-6);
  const yCarb = (value) => BASELINE - (BASELINE - TOP) * Math.min(1, value / carbMax);
  const yInsulin = (value) => BASELINE - (BASELINE - TOP) * Math.min(1, value / insulinMax);
  const points = (series, scale) => series.map((point) => ({ x: x(point.t), y: scale(point.v) }));
  const path = (series, scale) => series.length > 1 ? monotoneXPath(points(series, scale)) : '';

  const aggregatePoints = points(aggregate, yCarb);
  const wash = aggregatePoints.length > 1
    ? `${monotoneXPath(aggregatePoints)} L ${aggregatePoints[aggregatePoints.length - 1].x} ${BASELINE} L ${aggregatePoints[0].x} ${BASELINE} Z`
    : '';
  const insulinPath = path(insulin, yInsulin);

  // A tick that would land within 10px of the one before it is skipped.
  const spaced = (ticks) => ticks.slice().sort((a, b) => a.t - b.t).reduce((kept, tick) => {
    const cx = x(tick.t);
    if (!kept.length || cx - kept[kept.length - 1].cx >= TICK_GAP) kept.push({ ...tick, cx });
    return kept;
  }, []);

  return <div className="mr-balance">
    <svg width="100%" height={HEIGHT} role="img" aria-label="Carbohydrate absorption and insulin activity across this review window">
      {wash && <path d={wash} fill="#AF751B" fillOpacity="0.09" stroke="none" />}
      {showMealLines && meals.map((meal) => <path key={meal.id} d={path(meal.series, yCarb)} fill="none"
        stroke={meal.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />)}
      {insulinPath && <>
        <path d={insulinPath} fill="none" stroke={CARD} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d={insulinPath} fill="none" stroke={INSULIN_COLOR} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </>}
      {spaced(mealTicks).map((tick, index) => <line key={`meal-${index}`} x1={tick.cx} x2={tick.cx} y1={BASELINE - 5} y2={BASELINE}
        stroke={tick.color} strokeWidth="2.4" strokeLinecap="round" />)}
      {spaced(doseTicks).map((tick, index) => <line key={`dose-${index}`} x1={tick.cx} x2={tick.cx} y1={BASELINE} y2={BASELINE + 5}
        stroke={INSULIN_COLOR} strokeWidth="2.4" strokeLinecap="round" />)}
    </svg>
  </div>;
}