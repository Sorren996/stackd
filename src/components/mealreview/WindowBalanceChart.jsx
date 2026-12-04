import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildWindowBalance } from '@/lib/mealWindowBalance';
import { monotoneXPath } from '@/lib/monotonePath';
import { clock } from '@/components/mealreview/reviewDisplay';

// Two aggregate curves across the review window: every meal's own absorption
// shape and every dose's own activity shape, added up and drawn on one shared
// axis. The axis carries no numbers — this describes timing, not a target.
const CARB = '#AF751B';
const INSULIN = '#C97A4F';
const CASING = '#FDF9F2';
const RUST = '#8C4A28';
const PLOT_H = 76;
const PAD_TOP = 12;
const PAD_X = 6;
const TICK = 4;

export default function WindowBalanceChart({ carbEntries = [], doses = [], from, to, now }) {
  const host = useRef(null);
  const [w, setW] = useState(320);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const measure = () => { if (el.clientWidth) setW(el.clientWidth); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const end = Math.min(Number(now) || Infinity, Number(to));
  const balance = useMemo(
    () => buildWindowBalance({ carbEntries, doses, from, to: end }),
    [carbEntries, doses, from, end]
  );

  if (!balance) return null;
  const { start, points, mealTimes, doseTimes, crossing, fillFrom, fillTo, hasCarbs, hasInsulin } = balance;

  const base = PAD_TOP + PLOT_H;
  const height = base + TICK + 8;
  const x = (t) => PAD_X + (w - PAD_X * 2) * (t - start) / Math.max(1, end - start);
  const y = (v) => base - PLOT_H * v;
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

  const label = crossing ? `AHEAD UNTIL ${clock(crossing.t).toUpperCase()}` : '';
  const labelX = Math.max(58, Math.min(w - 58, crossX));

  return (
    <div ref={host}>
      <svg width="100%" height={height} role="img"
        aria-label={crossing
          ? `Estimated carb absorption and insulin activity across this review window. Carbs are ahead until ${clock(crossing.t)}.`
          : 'Estimated carb absorption and insulin activity across this review window.'}>
        <line x1="0" x2={w} y1={base} y2={base} stroke="var(--mr-line)" />

        {fillPath && <path d={fillPath} fill={CARB} fillOpacity="0.14" stroke="none" />}

        {hasCarbs && <path d={monotoneXPath(carbPts)} fill="none" stroke={CARB} strokeWidth="2.4"
          strokeLinecap="round" strokeLinejoin="round" />}

        {hasInsulin && <>
          <path d={monotoneXPath(insulinPts)} fill="none" stroke={CASING} strokeWidth="5.6"
            strokeLinecap="round" strokeLinejoin="round" />
          <path d={monotoneXPath(insulinPts)} fill="none" stroke={INSULIN} strokeWidth="2.6"
            strokeLinecap="round" strokeLinejoin="round" />
        </>}

        {mealTimes.map((t) => <line key={`meal-${t}`} x1={x(t)} x2={x(t)} y1={base} y2={base - TICK}
          stroke={CARB} strokeWidth="2.4" strokeLinecap="round" />)}
        {doseTimes.map((t) => <line key={`dose-${t}`} x1={x(t)} x2={x(t)} y1={base} y2={base + TICK}
          stroke={INSULIN} strokeWidth="2.4" strokeLinecap="round" />)}

        {crossing && <>
          <line x1={crossX} x2={crossX} y1={PAD_TOP} y2={base} stroke={RUST} strokeOpacity="0.32"
            strokeWidth="1" strokeDasharray="2 3" />
          <circle cx={crossX} cy={crossY} r="4.2" fill={RUST} stroke={CASING} strokeWidth="1.6" />
          <text x={labelX} y={PAD_TOP - 3} textAnchor="middle" fontSize="9.5" fontWeight="700"
            letterSpacing="0.1em" fill={RUST}>{label}</text>
        </>}
      </svg>
      <p className="mr-legend" style={{ marginTop: 4 }}>
        <span><i className="mr-dot" style={{ background: CARB }} />Carbs</span>
        <span><i className="mr-dot" style={{ background: INSULIN }} />Insulin</span>
      </p>
    </div>
  );
}