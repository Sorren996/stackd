import { useLayoutEffect, useRef, useState } from 'react';
import { buildGlucoseSegments } from '@/lib/glucoseSeries';
import { monotoneXPath, monotoneXValue } from '@/lib/monotonePath';
import { clock } from '@/components/mealreview/reviewDisplay';
import WindowBalanceChart from '@/components/mealreview/WindowBalanceChart';

// One cream card, one column: the measured glucose trace, a hairline, the
// carbs-versus-insulin strip, a hairline and the caption row. Both plots are
// measured by this host and drawn inside the same 8px inset, so their time
// axes line up column for column. No text is drawn inside a plot.
const PAD_X = 8;
const HEIGHT = 76;
const PAD_TOP = 6;
const PLOT_H = 64;

// Markers answer a tap (the log preview popover) and a long press (Edit and
// Delete). The plot itself is left alone: it pans, it does not swipe.
export default function MealWindowChart({ glucoseReadings = [], from, to, now, targetLow = 70, targetHigh = 180, markers = [], carbEntries = [], doses = [], startValue, onMarkerTap, onMarkerLongPress }) {
  const host = useRef(null), [w, setW] = useState(320), press = useRef({ timer: 0, fired: false });
  useLayoutEffect(() => { const el = host.current, measure = () => { if (el.clientWidth) setW(el.clientWidth); }; measure(); const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect(); }, []);
  const end = Math.min(now, to), rows = glucoseReadings.filter(r => r?.source !== 'system' && !r?.is_interpolated && r?.value != null).map(r => ({ time: Date.parse(r.recorded_at), value: Number(r.value) })).filter(p => p.time >= from && p.time <= end && Number.isFinite(p.value)).sort((a, b) => a.time - b.time);
  if (rows.length && Number.isFinite(startValue) && rows[0].time > from) rows.unshift({ time: from, value: startValue });
  const points = rows.filter((p, i) => !i || rows[i - 1].time !== p.time), values = points.map(p => p.value);
  const lo = Math.min(...values, targetLow, 180) - 12, hi = Math.max(...values, targetHigh, 180) + 12;
  const plotW = Math.max(1, w - PAD_X * 2);
  const x = t => PAD_X + plotW * (t - from) / Math.max(1, to - from), y = v => PAD_TOP + PLOT_H * (hi - v) / (hi - lo);
  const lines = buildGlucoseSegments(points).map(run => run.map(p => ({ x: x(p.time), y: y(p.value) })));
  const begin = (m, e) => { press.current.fired = false; clearTimeout(press.current.timer); press.current.timer = setTimeout(() => { press.current.fired = true; onMarkerLongPress?.(m, e.currentTarget.getBoundingClientRect()); }, 500); };
  const stop = () => clearTimeout(press.current.timer);
  const tap = (m, el) => { if (press.current.fired) { press.current.fired = false; return; } onMarkerTap?.(m, el.getBoundingClientRect()); };
  return <div className="mr-plot-card">
    <div ref={host}>{points.length < 2 ? <div className="mr-wait">Waiting for post-meal readings</div> : <svg width="100%" height={HEIGHT} role="img" style={{ overflow: 'visible' }} aria-label="Measured glucose across the meal review window">
      <line x1={PAD_X} x2={w - PAD_X} y1={y(180)} y2={y(180)} stroke="var(--mr-line)" />
      {lines.map((line, i) => line.length === 1 ? <circle key={i} cx={line[0].x} cy={line[0].y} r="1.2" fill="var(--mr-ink)" /> : <path key={i} d={monotoneXPath(line)} stroke="var(--mr-ink)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
      {[...markers].sort((a, b) => a.time - b.time).map(m => {
        const cx = x(m.time), line = lines.find(l => l.length && cx >= l[0].x && cx <= l.at(-1).x), cy = line ? monotoneXValue(line, cx) ?? BASE_FALLBACK : BASE_FALLBACK;
        return <g key={m.id} role="button" tabIndex={0} style={{ cursor: 'pointer', outline: 'none' }}
          aria-label={`${m.name} at ${clock(m.time)}. Edit and delete are available.`}
          onPointerDown={(e) => begin(m, e)} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
          onClick={(e) => tap(m, e.currentTarget)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onMarkerTap?.(m, e.currentTarget.getBoundingClientRect()); } }}>
          <circle cx={cx} cy={cy} r="12" fill="transparent" />
          <circle cx={cx} cy={cy} r="4" fill="var(--mr-marker)" stroke="var(--mr-card)" strokeWidth="1.8" />
        </g>;
      })}</svg>}</div>
    <WindowBalanceChart carbEntries={carbEntries} doses={doses} from={from} to={to} width={w} />
  </div>;
}

// A marker with no drawable line behind it sits on the band's floor.
const BASE_FALLBACK = PAD_TOP + PLOT_H - 6;