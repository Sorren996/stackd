import { useMemo } from 'react';
import { buildWindowBalance } from '@/lib/mealWindowBalance';
import { monotoneXPath } from '@/lib/monotonePath';
import { clock } from '@/components/mealreview/reviewDisplay';

// A quiet strip under the window's glucose trace, sharing that trace's x
// domain, its left and right insets and its card. It carries no axis of its
// own: every meal's own absorption shape and every dose's own activity shape
// are added up on the one clock above, and the two lines are named at their
// right ends instead of in a legend row.
const CARB = '#AF751B';
const INSULIN = '#C97A4F';
const CASING = '#FDF9F2';
const RUST = '#8C4A28';
const HEIGHT = 84;
const PAD_X = 6;
const PAD_TOP = 16;
const BASE = 72;
const PLOT_H = BASE - PAD_TOP;
const TICK = 4;
// The chip needs this much room to the right of the marker; less and the
// sentence moves into the caption line under the strip.
const CHIP_CLEARANCE = 90;
// Two baseline ticks closer than this would read as a comb, so the second is
// dropped and the window thins itself.
const TICK_GAP = 14;

export default function WindowBalanceChart({ carbEntries = [], doses = [], from, to, width }) {
  const balance = useMemo(
    () => buildWindowBalance({ carbEntries, doses, from, to }),
    [carbEntries, doses, from, to]
  );
  if (!balance || !(width > 0)) return null;
  const { points, mealTimes, doseTimes, crossing, fillFrom, fillTo, hasCarbs, hasInsulin } = balance;

  const span = Math.max(1, to - from);
  const x = (t) => PAD_X + (width - PAD_X * 2) * (t - from) / span;
  const y = (v) => BASE - PLOT_H * v;
  const carbPts = points.map((p) => ({ x: x(p.t), y: y(p.carbs) }));
  const insulinPts = points.map((p) => ({ x: x(p.t), y: y(p.insulin) }));

  const crossX = crossing ? x(crossing.t) : 0;
  const crossY = crossing ? y(crossing.value) : 0;

  let fillPath = '';
  if (crossing && fillFrom >= 0) {
    const top = carbPts.slice(fillFrom, fillTo).concat({ x: crossX, y: crossY });
    const bottom = insulinPts.slice(fillFrom, fillTo).reverse().concat({ x: crossX, y: crossY });
    fillPath = `M ${top.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ')}`
      + ` L ${bottom.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ')} Z`;
  }

  const thinned = (times) => {
    const kept = [];
    let last = -Infinity;
    [...times].sort((a, b) => a - b).forEach((t) => {
      const px = x(t);
      if (px - last < TICK_GAP) return;
      last = px;
      kept.push(t);
    });
    return kept;
  };

  // The two lines are named at their own right ends, nudged apart only when
  // the ends would otherwise sit on top of each other.
  const carbEndY = carbPts[carbPts.length - 1].y;
  const insulinEndY = insulinPts[insulinPts.length - 1].y;
  let carbLabelY = carbEndY - 4;
  let insulinLabelY = insulinEndY - 4;
  if (Math.abs(carbLabelY - insulinLabelY) < 11) {
    if (carbLabelY <= insulinLabelY) { carbLabelY -= 6; insulinLabelY += 6; }
    else { carbLabelY += 6; insulinLabelY -= 6; }
  }
  const clampLabel = (v) => Math.min(BASE - 2, Math.max(PAD_TOP, v));

  const inChip = crossing && width - crossX >= CHIP_CLEARANCE;
  const chipX = Math.max(30, Math.min(width - PAD_X, crossX));
  const caption = crossing && !inChip ? `Carbs ahead until ${clock(crossing.t)}.` : '';

  return (
    <>
      <div className="mr-plot-rule" />
      <svg width="100%" height={HEIGHT} role="img"
        aria-label={crossing
          ? `Estimated carb absorption and insulin activity across this review window. Carbs are ahead until ${clock(crossing.t)}.`
          : 'Estimated carb absorption and insulin activity across this review window.'}>
        <line x1={PAD_X} x2={width - PAD_X} y1={BASE} y2={BASE} stroke="var(--mr-line)" strokeWidth="1" />

        {fillPath && <path d={fillPath} fill={CARB} fillOpacity="0.14" stroke="none" />}

        {hasCarbs && <path d={monotoneXPath(carbPts)} fill="none" stroke={CARB} strokeWidth="2.4"
          strokeLinecap="round" strokeLinejoin="round" />}

        {hasInsulin && <>
          <path d={monotoneXPath(insulinPts)} fill="none" stroke={CASING} strokeWidth="5.6"
            strokeLinecap="round" strokeLinejoin="round" />
          <path d={monotoneXPath(insulinPts)} fill="none" stroke={INSULIN} strokeWidth="2.6"
            strokeLinecap="round" strokeLinejoin="round" />
        </>}

        {thinned(mealTimes).map((t) => <line key={`meal-${t}`} x1={x(t)} x2={x(t)} y1={BASE - TICK} y2={BASE}
          stroke={CARB} strokeWidth="1.5" strokeLinecap="round" />)}
        {thinned(doseTimes).map((t) => <line key={`dose-${t}`} x1={x(t)} x2={x(t)} y1={BASE} y2={BASE + TICK}
          stroke={INSULIN} strokeWidth="1.5" strokeLinecap="round" />)}

        {crossing && <>
          <line x1={crossX} x2={crossX} y1={crossY} y2={BASE} stroke={RUST} strokeOpacity="0.35"
            strokeWidth="1" strokeDasharray="2 3" />
          <circle cx={crossX} cy={crossY} r="4.2" fill={RUST} stroke={CASING} strokeWidth="1.6" />
          {inChip && <text x={chipX} y={crossY - 8} textAnchor="middle" fontSize="9" fontWeight="700"
            letterSpacing="0.1em" fill={RUST}>{`AHEAD UNTIL ${clock(crossing.t).toUpperCase()}`}</text>}
        </>}

        {hasCarbs && <text x={width - PAD_X} y={clampLabel(carbLabelY)} textAnchor="end" fontSize="9"
          fontWeight="700" letterSpacing="0.12em" fill={CARB}>CARBS</text>}
        {hasInsulin && <text x={width - PAD_X} y={clampLabel(insulinLabelY)} textAnchor="end" fontSize="9"
          fontWeight="700" letterSpacing="0.12em" fill={INSULIN}>INSULIN</text>}
      </svg>
      {caption && <p className="mr-caption">{caption}</p>}
    </>
  );
}