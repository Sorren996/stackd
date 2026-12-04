import { useLayoutEffect, useRef, useState } from 'react';
import { buildGlucoseSegments } from '@/lib/glucoseSeries';
import { monotoneXPath, monotoneXValue } from '@/lib/monotonePath';
import { clock } from '@/components/mealreview/reviewDisplay';
import WindowBalanceChart from '@/components/mealreview/WindowBalanceChart';

// Markers answer a tap (the log preview popover) and a long press (Edit and
// Delete). The plot itself is left alone: it pans, it does not swipe.
//
// This is the window's one card: the measured glucose trace on top, a single
// hairline, then the carbs-versus-insulin strip underneath. Both plots are
// measured by the same host and use the same 6px insets, so they share one
// column and one time axis.
export default function MealWindowChart({ glucoseReadings = [], from, to, now, targetLow = 70, targetHigh = 180, markers = [], carbEntries = [], doses = [], startValue, onMarkerTap, onMarkerLongPress }) {
  const host = useRef(null), [w, setW] = useState(320), press = useRef({ timer: 0, fired: false });
  useLayoutEffect(() => { const el = host.current, measure = () => { if (el.clientWidth) setW(el.clientWidth); }; measure(); const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect(); }, []);
  const end = Math.min(now, to), rows = glucoseReadings.filter(r => r?.source !== 'system' && !r?.is_interpolated && r?.value != null).map(r => ({ time: Date.parse(r.recorded_at), value: Number(r.value) })).filter(p => p.time >= from && p.time <= end && Number.isFinite(p.value)).sort((a, b) => a.time - b.time);
  if (rows.length && Number.isFinite(startValue) && rows[0].time > from) rows.unshift({ time: from, value: startValue });
  const points = rows.filter((p, i) => !i || rows[i - 1].time !== p.time), values = points.map(p => p.value);
  const lo = Math.min(...values, targetLow, 180) - 12, hi = Math.max(...values, targetHigh, 180) + 12;
  const x = t => 6 + (w - 12) * (t - from) / Math.max(1, to - from), y = v => 8 + 74 * (hi - v) / (hi - lo);
  const lines = buildGlucoseSegments(points).map(run => run.map(p => ({ x: x(p.time), y: y(p.value) })));
  const lanes = [];
  const begin = (m, e) => { press.current.fired = false; clearTimeout(press.current.timer); press.current.timer = setTimeout(() => { press.current.fired = true; onMarkerLongPress?.(m, e.currentTarget.getBoundingClientRect()); }, 500); };
  const stop = () => clearTimeout(press.current.timer);
  const tap = (m, el) => { if (press.current.fired) { press.current.fired = false; return; } onMarkerTap?.(m, el.getBoundingClientRect()); };
  return <div className="mr-plot-card">
    <div ref={host}>{points.length < 2 ? <div className="mr-wait">Waiting for post-meal readings</div> : <svg width="100%" height="120" role="img" aria-label="Measured glucose across the meal review window">
      <rect x="0" width={w} y={y(targetHigh)} height={Math.max(0, y(targetLow) - y(targetHigh))} fill="var(--mr-band)" /><line x1="0" x2={w} y1={y(180)} y2={y(180)} stroke="var(--mr-line)" />
      {lines.map((line, i) => line.length === 1 ? <circle key={i} cx={line[0].x} cy={line[0].y} r="1.2" fill="var(--mr-ink)" /> : <path key={i} d={monotoneXPath(line)} stroke="var(--mr-ink)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
      {[...markers].sort((a, b) => a.time - b.time).map(m => {
        const cx = x(m.time), line = lines.find(l => l.length && cx >= l[0].x && cx <= l.at(-1).x), cy = line ? monotoneXValue(line, cx) ?? 82 : 82;
        const tx = Math.max(25, Math.min(w - 25, cx)), lane = lanes[0] != null && tx - lanes[0] < 51 ? 1 : 0; lanes[lane] = tx;
        return <g key={m.id} role="button" tabIndex={0} style={{ cursor: 'pointer', outline: 'none' }}
          aria-label={`${m.name} at ${clock(m.time)}. Edit and delete are available.`}
          onPointerDown={(e) => begin(m, e)} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
          onClick={(e) => tap(m, e.currentTarget)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onMarkerTap?.(m, e.currentTarget.getBoundingClientRect()); } }}>
          <circle cx={cx} cy={cy} r="4" fill="var(--mr-marker)" stroke="var(--mr-card)" strokeWidth="1.8" />
          <text x={tx} y={96 + 12 * lane} textAnchor="middle" fontSize="9" fill="var(--mr-faint)">{clock(m.time)}</text>
        </g>;
      })}</svg>}</div>
    <WindowBalanceChart carbEntries={carbEntries} doses={doses} from={from} to={to} width={w} />
  </div>;
}