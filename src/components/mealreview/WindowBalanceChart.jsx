import { useMemo } from 'react';
import { buildWindowBalance } from '@/lib/mealWindowBalance';
import { monotoneXPath } from '@/lib/monotonePath';
import { clock } from '@/components/mealreview/reviewDisplay';

// The strip band of the window card: a baseline, the two aggregate curves and
// one dot where they cross. No text is drawn inside the plot — the time ticks
// and the caption are HTML rows beneath it, so nothing can clip.
const CARB = '#AF751B';
const INSULIN = '#C97A4F';
const CASING = '#FDF9F2';
const RUST = '#8C4A28';
const HEIGHT = 84;
const PAD_X = 8;
const PAD_TOP = 16;
const BASE = 68;
const PLOT_H = BASE - PAD_TOP;
const TICKS = [6, 50, 94];

export default function WindowBalanceChart({ carbEntries = [], doses = [], from, to, width }) {
  const balance = useMemo(
    () => buildWindowBalance({ carbEntries, doses, from, to }),
    [carbEntries, doses, from, to]
  );
  if (!balance || !(width > 0)) return null;
  const { points, crossing, fillFrom, fillTo, hasCarbs, hasInsulin } = balance;

  const plotW = Math.max(1, width - PAD_X * 2);
  const span = Math.max(1, to - from);
  const x = (t) => PAD_X + plotW * (t - from) / span;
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

  const ticks = [from, from + span / 2, to];

  return (
    <>
      <div className="mr-rule" />
      <svg width="100%" height={HEIGHT} role="img" style={{ overflow: 'visible' }}
        aria-label={crossing
          ? `Estimated carb absorption and insulin activity across this review window. Carbs are ahead until ${clock(crossing.t)}.`
          : 'Estimated carb absorption and insulin activity across this review window.'}>
        <line x1={PAD_X} x2={width - PAD_X} y1={BASE} y2={BASE} stroke="var(--mr-line)" strokeWidth="1" />

        {fillPath && <path d={fillPath} fill={CARB} fillOpacity="0.12" stroke="none" />}

        {hasCarbs && <path d={monotoneXPath(carbPts)} fill="none" stroke={CARB} strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round" />}

        {hasInsulin && <>
          <path d={monotoneXPath(insulinPts)} fill="none" stroke={CASING} strokeWidth="5.2"
            strokeLinecap="round" strokeLinejoin="round" />
          <path d={monotoneXPath(insulinPts)} fill="none" stroke={INSULIN} strokeWidth="2.2"
            strokeLinecap="round" strokeLinejoin="round" />
        </>}

        {crossing && <circle cx={crossX} cy={crossY} r="3.4" fill={RUST} stroke={CASING} strokeWidth="1.6" />}
      </svg>
      <div className="mr-ticks">
        {ticks.map((t, i) => <span key={i} style={{ left: `${TICKS[i]}%` }}>{clock(t)}</span>)}
      </div>
      <div className="mr-rule" />
      <div className="mr-caption-row">
        {crossing && <span className="mr-caption">{`Carbs ahead until ${clock(crossing.t)}.`}</span>}
        <span className="mr-caption-label">CARBS · INSULIN</span>
      </div>
    </>
  );
}