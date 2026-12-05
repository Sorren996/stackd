import { monotoneXPath } from '@/lib/monotonePath';
import { INSULIN_COLOR, plotX } from '@/lib/mealWindowBalance';

// The band beneath the glucose plot. It shares the plot's time domain and its
// 6px insets, so every curve sits directly under the moment it belongs to.
const HEIGHT = 56, BASELINE = 46, TOP = 6, CARD = '#FDF9F2';

export default function WindowBalanceRow({ balance, width }) {
  const { from, to, end, meals, aggregate, insulin, showMealLines, mealTicks, doseTicks } = balance;
  const x = (time) => plotX(time, width, from, to);
  const carbPeak = Math.max(...aggregate.map((point) => point.v), 1e-6);
  const insulinPeak = Math.max(...insulin.map((point) => point.v), 1e-6);
  const yCarb = (value) => BASELINE - (BASELINE - TOP) * Math.min(1, value / carbPeak);
  const yInsulin = (value) => BASELINE - (BASELINE - TOP) * Math.min(1, value / insulinPeak);
  const points = (series, scale) => series.map((point) => ({ x: x(point.t), y: scale(point.v) }));

  const aggregatePoints = points(aggregate, yCarb);
  const wash = aggregatePoints.length > 1
    ? `${monotoneXPath(aggregatePoints)} L ${aggregatePoints[aggregatePoints.length - 1].x} ${BASELINE} L ${aggregatePoints[0].x} ${BASELINE} Z`
    : '';
  const insulinPoints = points(insulin, yInsulin);
  const insulinPath = insulinPoints.length > 1 ? monotoneXPath(insulinPoints) : '';
  const hasInsulin = insulin.some((point) => point.v > 0);
  const last = (series) => series[series.length - 1].v;

  const dots = [
    ...(showMealLines ? meals.map((meal) => ({ key: meal.id, color: meal.color, y: yCarb(last(meal.series)) })) : []),
    ...(hasInsulin ? [{ key: 'insulin', color: INSULIN_COLOR, y: yInsulin(last(insulin)) }] : []),
  ];

  return <div className="mr-balance">
    <svg width="100%" height={HEIGHT} role="img" aria-label="Carbohydrate absorption and insulin activity across this review window">
      {wash && <path d={wash} fill="#AF751B" fillOpacity="0.09" stroke="none" />}
      {showMealLines && meals.map((meal) => <path key={meal.id} d={monotoneXPath(points(meal.series, yCarb))} fill="none"
        stroke={meal.color} strokeOpacity="0.85" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />)}
      {hasInsulin && <>
        <path d={insulinPath} fill="none" stroke={CARD} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d={insulinPath} fill="none" stroke={INSULIN_COLOR} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </>}
      {mealTicks.map((tick, index) => <line key={`meal-${index}`} x1={x(tick.t)} x2={x(tick.t)} y1={BASELINE - 5} y2={BASELINE}
        stroke={tick.color} strokeWidth="2" strokeLinecap="round" />)}
      {doseTicks.map((tick, index) => <line key={`dose-${index}`} x1={x(tick.t)} x2={x(tick.t)} y1={BASELINE} y2={BASELINE + 5}
        stroke={INSULIN_COLOR} strokeWidth="2" strokeLinecap="round" />)}
      {dots.map((dot) => <circle key={dot.key} cx={x(end)} cy={dot.y} r="2.4" fill={dot.color} stroke={CARD} strokeWidth="1" />)}
    </svg>
  </div>;
}