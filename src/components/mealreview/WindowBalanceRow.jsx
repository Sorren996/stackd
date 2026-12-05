import { monotoneXPath } from '@/lib/monotonePath';
import { INSULIN_COLOR, plotX } from '@/lib/mealWindowBalance';

// The band beneath the glucose plot. It shares the plot's time domain, its 6px
// insets and the plot's own measured width, so a curve and a marker at the same
// moment sit on the identical pixel column.
const HEIGHT = 56, BASELINE = 46, TOP = 6, CARD = '#FDF9F2', TICK_GAP = 10;

// What has happened is solid; what is still to come is dashed and faded, so the
// two never read as the same thing.
const splitAt = (series, end) => {
  const cut = series.findIndex((point) => point.t > end);
  if (cut === -1) return [series, []];
  if (cut === 0) return [[], series]; // logged after now: all of it is forecast
  return [series.slice(0, cut), series.slice(cut - 1)];
};

export default function WindowBalanceRow({ balance, width }) {
  const { from, to, end, meals, aggregate, insulin, showMealLines, mealTicks, doseTicks } = balance;
  const x = (time) => plotX(time, width, from, to);

  // One shared carb scale: every per-meal line and the wash are divided by the
  // wash's own peak, so the wash edge meets the top of the stack exactly.
  const carbMax = Math.max(...aggregate.map((point) => point.v), 1e-6);
  const insulinMax = Math.max(...insulin.map((point) => point.v), 1e-6);
  const yCarb = (value) => BASELINE - (BASELINE - TOP) * Math.min(1, value / carbMax);
  const yInsulin = (value) => BASELINE - (BASELINE - TOP) * Math.min(1, value / insulinMax);
  const points = (series, scale) => series.map((point) => ({ x: x(point.t), y: scale(point.v) }));
  const path = (series, scale) => series.length > 1 ? monotoneXPath(points(series, scale)) : '';
  const area = (series, scale) => {
    const mapped = points(series, scale);
    return mapped.length > 1
      ? `${monotoneXPath(mapped)} L ${mapped[mapped.length - 1].x} ${BASELINE} L ${mapped[0].x} ${BASELINE} Z`
      : '';
  };
  const segments = (series, scale) => {
    const [before, after] = splitAt(series, end);
    return { solid: path(before, scale), dashed: path(after, scale) };
  };

  const washBefore = area(splitAt(aggregate, end)[0], yCarb);
  const washAfter = area(splitAt(aggregate, end)[1], yCarb);
  const insulinCurve = segments(insulin, yInsulin);

  // A tick that would land within 10px of the one before it is skipped.
  const spaced = (ticks) => ticks.slice().sort((a, b) => a.t - b.t).reduce((kept, tick) => {
    const cx = x(tick.t);
    if (!kept.length || cx - kept[kept.length - 1].cx >= TICK_GAP) kept.push({ ...tick, cx });
    return kept;
  }, []);

  return <div className="mr-balance">
    <svg width="100%" height={HEIGHT} role="img" aria-label="Carbohydrate absorption and insulin activity across this review window">
      {washBefore && <path d={washBefore} fill="#AF751B" fillOpacity="0.09" stroke="none" />}
      {washAfter && <path d={washAfter} fill="#AF751B" fillOpacity="0.04" stroke="none" />}
      {showMealLines && meals.map((meal) => {
        const curve = segments(meal.series, yCarb);
        return <g key={meal.id}>
          {curve.solid && <path d={curve.solid} fill="none" stroke={meal.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
          {curve.dashed && <path d={curve.dashed} fill="none" stroke={meal.color} strokeWidth="2" strokeOpacity="0.45" strokeDasharray="4 4" strokeLinecap="round" strokeLinejoin="round" />}
        </g>;
      })}
      {insulinCurve.solid && <path d={insulinCurve.solid} fill="none" stroke={CARD} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />}
      {insulinCurve.dashed && <path d={insulinCurve.dashed} fill="none" stroke={CARD} strokeWidth="5" strokeDasharray="4 4" strokeLinecap="round" strokeLinejoin="round" />}
      {insulinCurve.solid && <path d={insulinCurve.solid} fill="none" stroke={INSULIN_COLOR} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
      {insulinCurve.dashed && <path d={insulinCurve.dashed} fill="none" stroke={INSULIN_COLOR} strokeWidth="2.2" strokeOpacity="0.45" strokeDasharray="4 4" strokeLinecap="round" strokeLinejoin="round" />}
      {spaced(mealTicks).map((tick, index) => <line key={`meal-${index}`} x1={tick.cx} x2={tick.cx} y1={BASELINE - 5} y2={BASELINE}
        stroke={tick.color} strokeWidth="2.4" strokeLinecap="round" />)}
      {spaced(doseTicks).map((tick, index) => <line key={`dose-${index}`} x1={tick.cx} x2={tick.cx} y1={BASELINE} y2={BASELINE + 5}
        stroke={INSULIN_COLOR} strokeWidth="2.4" strokeLinecap="round" />)}
      <line x1={x(end)} x2={x(end)} y1={0} y2={BASELINE} stroke="#8C4A28" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="3 3" />
    </svg>
  </div>;
}