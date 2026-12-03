import { useMemo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { ComposedChart, Bar, Area, XAxis, YAxis, ReferenceLine } from "recharts";
import { format } from "date-fns";
import { bucketGlucoseForCandles } from "@/lib/glucoseBucketing";
import { generateActivityCurve, getInsulinProfile, isBasalInsulinType } from "@/lib/insulinPharmacology";
import { GLUCOSE_STATUS_COLORS, FIXED_LOW_REFERENCE } from "@/lib/glucoseStatus";
import { useIsLightTheme } from "@/lib/theme";
import { getGraphTheme } from "@/lib/graphTheme";
import { formatGlucose, formatGlucoseReading, glucoseReadingUnit } from "@/lib/glucoseUnits";

const HOUR_MS = 60 * 60 * 1000;
const STEP_MS = 15 * 60 * 1000;
const GLUCOSE_MIN = 40;
const GLUCOSE_MAX = 250;
const INSULIN_PLANE_HEIGHT = 82;
const LOWER_GAP = 4;

const PALETTE = {
  surface: "#fdf9f2",
  cardBg: "#fdf9f2",
  muted: "#8a7f70",
  green: "#5b6550",
  high: "#af751b",
  low: "#c97060",
  spike: "#c97060",
};

function valueToY(value, marginTop, plotHeight, min, max) {
  const clamped = Math.min(Math.max(value, min), max);
  return marginTop + (max - clamped) / (max - min) * plotHeight;
}

function avgDotColor(avg, targetLow, targetHigh, inRangeColor = "#ffffff") {
  if (avg == null) return inRangeColor;
  if (avg > targetHigh) return PALETTE.high;
  if (avg < targetLow) return PALETTE.low;
  return inRangeColor;
}

/**
 * Refined hourly candlestick: a narrow rounded stem spanning high→low with a
 * crisp average dot. Only the portion above the upper target fades into the
 * high color, and only the portion below the lower target fades into the low
 * color — the rest stays neutral.
 */
function CandlestickShape(props) {
  const { x, width, payload, marginTop, plotHeight, targetHighY, targetLowY, targetLow, targetHigh, glucoseMin, glucoseMax, inRangeColor } = props;
  if (payload.high == null || payload.low == null) return null;

  const rawHigh = payload.high;
  const rawLow = payload.low;
  const plotTop = marginTop;
  const plotBottom = marginTop + plotHeight;
  const MIN_EDGE_BODY = 8;

  // A candle whose entire range falls outside the viewport would otherwise clamp
  // to a single edge and collapse to a sliver. Pin a visible body at the edge so
  // there's always a marker, with a small cap line signalling it extends beyond.
  const entirelyAbove = rawLow > glucoseMax;
  const entirelyBelow = rawHigh < glucoseMin;

  let drawHighY = valueToY(rawHigh, marginTop, plotHeight, glucoseMin, glucoseMax);
  let drawLowY = valueToY(rawLow, marginTop, plotHeight, glucoseMin, glucoseMax);
  if (entirelyAbove) {
    drawHighY = plotTop;
    drawLowY = plotTop + MIN_EDGE_BODY;
  } else if (entirelyBelow) {
    drawLowY = plotBottom;
    drawHighY = plotBottom - MIN_EDGE_BODY;
  }

  const avgY = valueToY(payload.avg, marginTop, plotHeight, glucoseMin, glucoseMax);
  const clampedAvgY = Math.min(Math.max(avgY, plotTop), plotBottom);

  const barWidth = Math.max(5, Math.min(13, width * 0.4));
  const barX = x + (width - barWidth) / 2;
  const barHeight = Math.max(2, drawLowY - drawHighY);
  const rx = Math.min(barWidth / 2, 3);

  const exceedsHigh = drawHighY < targetHighY;
  const belowLow = drawLowY > targetLowY;
  const redBottom = Math.min(targetHighY, drawLowY);
  const blueTop = Math.max(targetLowY, drawHighY);
  const dotColor = avgDotColor(payload.avg, targetLow, targetHigh, inRangeColor);

  return (
    <g>
      <rect x={barX} y={drawHighY} width={barWidth} height={barHeight} rx={rx} fill="rgba(63,56,48,0.18)" />
      {exceedsHigh && redBottom > drawHighY && (
        <rect x={barX} y={drawHighY} width={barWidth} height={redBottom - drawHighY} fill="url(#candle_high_fade)" />
      )}
      {belowLow && drawLowY > blueTop && (
        <rect x={barX} y={blueTop} width={barWidth} height={drawLowY - blueTop} fill="url(#candle_low_fade)" />
      )}
      <circle cx={x + width / 2} cy={clampedAvgY} r={3.4} fill={dotColor} />
      <circle cx={x + width / 2} cy={clampedAvgY} r={3.4} fill="none" stroke="rgba(253,249,242,0.8)" strokeWidth={1} />
      {entirelyAbove && (
        <line x1={barX - 1} y1={plotTop} x2={barX + barWidth + 1} y2={plotTop} stroke={PALETTE.high} strokeWidth={1.5} strokeLinecap="round" />
      )}
      {entirelyBelow && (
        <line x1={barX - 1} y1={plotBottom} x2={barX + barWidth + 1} y2={plotBottom} stroke={PALETTE.low} strokeWidth={1.5} strokeLinecap="round" />
      )}
    </g>
  );
}

function TimeAxisTick({ x, y, payload, fill }) {
  const date = new Date(payload.value);
  if (date.getHours() % 6 !== 0) return null;
  return (
    <text x={x} y={y + 11} textAnchor="middle" fill={fill} fontSize={9} fontWeight={600} letterSpacing={0.4}>
      {format(date, "h a")}
    </text>
  );
}

function doseTime(dose) {
  return new Date(dose.administered_at || dose.created_at || dose.created_date).getTime();
}

export default function CandlestickView({
  glucoseReadings,
  doses,
  carbEntries = [],
  targetRange,
  chartWidth,
  chartHeight,
  marginTop,
  xAxisHeight,
  domainStart,
  domainEnd,
  glucoseMin = 40,
  glucoseMax = 400,
  highReference = 250,
}) {
  const targetLow = targetRange.low;
  const targetHigh = targetRange.high;
  const plotHeight = chartHeight - marginTop - xAxisHeight;
  const targetHighY = valueToY(targetHigh, marginTop, plotHeight, glucoseMin, glucoseMax);
  const targetLowY = valueToY(targetLow, marginTop, plotHeight, glucoseMin, glucoseMax);
  const gTheme = getGraphTheme(useIsLightTheme());

  const candleData = useMemo(
    () => bucketGlucoseForCandles(glucoseReadings, domainStart, domainEnd),
    [glucoseReadings, domainStart, domainEnd]
  );

  const chartData = useMemo(
    () => candleData.map((candle) => ({ ...candle, bg: glucoseMax })),
    [candleData, glucoseMax]
  );

  // Insulin pharmacokinetic activity curves, compressed for the 24h scale.
  const insulinCurves = useMemo(
    () =>
      (doses || [])
        .map((dose, i) => {
          const curve = generateActivityCurve(dose, 15);
          if (!curve.length) return null;
          const units = Number(dose.units) || 0;
          if (!units) return null;
          const isBasal = isBasalInsulinType(dose.insulin_type);
          const profile = getInsulinProfile(dose.insulin_type);
          return {
            key: `c24dose_${i}`,
            dose,
            curve,
            units,
            isBasal,
            color: profile?.color || "#5ba3b8",
          };
        })
        .filter(Boolean),
    [doses]
  );

  const maxBolusUnits = useMemo(
    () => Math.max(...insulinCurves.filter((d) => !d.isBasal).map((d) => d.units), 1),
    [insulinCurves]
  );
  const maxBasalUnits = useMemo(
    () => Math.max(...insulinCurves.filter((d) => d.isBasal).map((d) => d.units), 1),
    [insulinCurves]
  );

  const insulinData = useMemo(() => {
    const points = [];
    for (let t = domainStart; t <= domainEnd; t += STEP_MS) {
      const point = { time: t };
      insulinCurves.forEach(({ key, curve, units, isBasal }) => {
        let activity = 0;
        if (curve.length && t >= curve[0].time && t <= curve[curve.length - 1].time) {
          let lo = 0;
          for (let j = 0; j < curve.length - 1; j++) {
            if (curve[j].time <= t && curve[j + 1].time >= t) {
              lo = j;
              break;
            }
          }
          const hi = Math.min(lo + 1, curve.length - 1);
          const span = curve[hi].time - curve[lo].time;
          const ratio = span > 0 ? (t - curve[lo].time) / span : 0;
          activity = curve[lo].activity + (curve[hi].activity - curve[lo].activity) * ratio;
        }
        const refMax = isBasal ? maxBasalUnits : maxBolusUnits;
        const visualMax = isBasal ? 30 : 70;
        point[key] = activity * (units / refMax) * visualMax;
      });
      points.push(point);
    }
    return points;
  }, [insulinCurves, domainStart, domainEnd, maxBolusUnits, maxBasalUnits]);

  const doseKeys = useMemo(
    () => insulinCurves.map((dc) => ({ key: dc.key, color: dc.color, isBasal: dc.isBasal })),
    [insulinCurves]
  );

  const timeTicks = [];
  for (let t = domainStart; t <= domainEnd; t += HOUR_MS) {
    timeTicks.push(t);
  }

  const rangeTotal = glucoseMax - glucoseMin;
  const highPct = ((glucoseMax - targetHigh) / rangeTotal * 100).toFixed(1);
  const lowPct = ((glucoseMax - targetLow) / rangeTotal * 100).toFixed(1);

  const candleCount = (domainEnd - domainStart) / HOUR_MS;
  const candleSlotWidth = chartWidth / candleCount;
  const totalMs = domainEnd - domainStart;

  const [activeTooltip, setActiveTooltip] = useState(null);

  const buildCandleTooltip = (candle, rect) => {
    const start = candle.time;
    const end = start + HOUR_MS;
    const hourValues = (glucoseReadings || [])
      .filter((r) => r.time >= start && r.time < end)
      .map((r) => Number(r.value))
      .filter((v) => Number.isFinite(v));
    const inRange = hourValues.filter((v) => v >= targetLow && v <= targetHigh).length;
    const tir = hourValues.length ? Math.round((inRange / hourValues.length) * 100) : null;
    const hourDoses = (doses || []).filter((d) => {
      const t = doseTime(d);
      return t >= start && t < end;
    });
    const hourCarbs = (carbEntries || []).filter((c) => {
      const t = new Date(c.consumed_at || c.created_date).getTime();
      return t >= start && t < end;
    });
    return { ...candle, rect, tir, readingCount: hourValues.length, hourDoses, hourCarbs };
  };

  const handleClick = (candle, event) => {
    if (candle.high == null) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setActiveTooltip((prev) => (prev && prev.time === candle.time ? null : buildCandleTooltip(candle, rect)));
  };

  useEffect(() => {
    if (!activeTooltip) return;
    const handler = (e) => {
      if (e.target.closest("[data-candle-touch]")) return;
      setActiveTooltip(null);
    };
    const onEsc = (e) => e.key === "Escape" && setActiveTooltip(null);
    document.addEventListener("pointerdown", handler);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("pointerdown", handler);
      document.removeEventListener("keydown", onEsc);
    };
  }, [activeTooltip]);

  if (!chartWidth) return null;

  const lowerTop = chartHeight + LOWER_GAP;

  return (
    <div className="relative" style={{ width: chartWidth }}>
      {/* ── UPPER PLANE: hourly glucose candlesticks ── */}
      <ComposedChart
        width={chartWidth}
        height={chartHeight}
        data={chartData}
        margin={{ top: marginTop, right: 0, left: 0, bottom: 0 }}
      >
        <defs>
          <linearGradient id="candle_range_grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5b6550" stopOpacity={0} />
            <stop offset={`${highPct}%`} stopColor="#5b6550" stopOpacity={0} />
            <stop offset={`${highPct}%`} stopColor="#5b6550" stopOpacity={0.04} />
            <stop offset={`${lowPct}%`} stopColor="#5b6550" stopOpacity={0.04} />
            <stop offset={`${lowPct}%`} stopColor="#5b6550" stopOpacity={0} />
            <stop offset="100%" stopColor="#5b6550" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="candle_high_fade" gradientUnits="userSpaceOnUse" x1="0" y1={marginTop} x2="0" y2={targetHighY}>
            <stop offset="0%" stopColor="#af751b" stopOpacity={0.55} />
            <stop offset="100%" stopColor="#af751b" stopOpacity={0.06} />
          </linearGradient>
          <linearGradient id="candle_low_fade" gradientUnits="userSpaceOnUse" x1="0" y1={targetLowY} x2="0" y2={marginTop + plotHeight}>
            <stop offset="0%" stopColor={GLUCOSE_STATUS_COLORS.low} stopOpacity={0.06} />
            <stop offset="100%" stopColor={GLUCOSE_STATUS_COLORS.low} stopOpacity={0.55} />
          </linearGradient>
        </defs>

        <XAxis
          dataKey="time"
          type="number"
          domain={[domainStart, domainEnd]}
          ticks={timeTicks}
          tick={<TimeAxisTick fill={gTheme.tickFill} />}
          axisLine={false}
          tickLine={false}
          height={xAxisHeight}
          interval={0}
        />
        <YAxis yAxisId="glucose" domain={[glucoseMin, glucoseMax]} allowDataOverflow hide />

        <Area yAxisId="glucose" type="monotoneX" dataKey="bg" stroke="none" fill="url(#candle_range_grad)" isAnimationActive={false} dot={false} />
        <ReferenceLine yAxisId="glucose" y={targetHigh} stroke={gTheme.refLineStroke} strokeWidth={1} strokeDasharray="3 5" />
        <ReferenceLine yAxisId="glucose" y={targetLow} stroke={gTheme.refLineStroke} strokeWidth={1} strokeDasharray="3 5" />
        <ReferenceLine
          yAxisId="glucose"
          y={highReference}
          stroke={GLUCOSE_STATUS_COLORS.high}
          strokeOpacity={0.45}
          strokeWidth={1}
          strokeDasharray="6 5"
        />
        <ReferenceLine
          yAxisId="glucose"
          y={FIXED_LOW_REFERENCE}
          stroke={GLUCOSE_STATUS_COLORS.low}
          strokeOpacity={0.4}
          strokeWidth={1}
          strokeDasharray="6 5"
        />

        <Bar
          yAxisId="glucose"
          dataKey="high"
          shape={<CandlestickShape marginTop={marginTop} plotHeight={plotHeight} targetHighY={targetHighY} targetLowY={targetLowY} targetLow={targetLow} targetHigh={targetHigh} glucoseMin={glucoseMin} glucoseMax={glucoseMax} inRangeColor={gTheme.inRangeColor} />}
          isAnimationActive={false}
        />
      </ComposedChart>

      {/* Touch targets for candle tooltips */}
      {candleData.map((candle) => {
        if (candle.high == null) return null;
        const x = ((candle.time - domainStart) / totalMs) * chartWidth;
        return (
          <div
            key={`touch_${candle.time}`}
            data-candle-touch
            className="absolute z-[25] cursor-pointer select-none"
            style={{ left: x, width: candleSlotWidth, top: 0, height: chartHeight, touchAction: "none", WebkitUserSelect: "none", userSelect: "none" }}
            onClick={(e) => handleClick(candle, e)}
          />
        );
      })}

      {/* ── LOWER PLANE: insulin activity ── */}
      <div className="absolute left-0 right-0" style={{ top: lowerTop }}>
        <ComposedChart
          width={chartWidth}
          height={INSULIN_PLANE_HEIGHT}
          data={insulinData}
          margin={{ top: 6, right: 0, left: 0, bottom: 0 }}
        >
          <defs>
            {doseKeys.map((k) => (
              <linearGradient key={`c24_insulin_${k.key}`} id={`c24_insulin_${k.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={k.color} stopOpacity={0.7} />
                <stop offset="100%" stopColor={k.color} stopOpacity={0.12} />
              </linearGradient>
            ))}
          </defs>
          <XAxis dataKey="time" type="number" domain={[domainStart, domainEnd]} ticks={timeTicks} tick={false} axisLine={false} tickLine={false} height={0} interval={0} />
          <YAxis yAxisId="insulin" domain={[0, 75]} hide />
          {doseKeys.filter((k) => k.isBasal).map((k) => (
            <Area key={k.key} yAxisId="insulin" type="basis" dataKey={k.key} stroke={k.color} strokeWidth={1} strokeOpacity={0.32} fill={`url(#c24_insulin_${k.key})`} fillOpacity={0.18} dot={false} activeDot={false} isAnimationActive={false} />
          ))}
          {doseKeys.filter((k) => !k.isBasal).map((k) => (
            <Area key={k.key} yAxisId="insulin" type="basis" dataKey={k.key} stroke={k.color} strokeWidth={1} strokeOpacity={0.4} fill={`url(#c24_insulin_${k.key})`} fillOpacity={0.22} dot={false} activeDot={false} isAnimationActive={false} />
          ))}
        </ComposedChart>
      </div>

      {/* ── Candlestick tooltip ── */}
      {activeTooltip && activeTooltip.rect && activeTooltip.high != null && createPortal(
        (() => {
          const tipW = 210;
          let left = activeTooltip.rect.left + activeTooltip.rect.width / 2 - tipW / 2;
          left = Math.max(8, Math.min(left, window.innerWidth - tipW - 8));
          const top = activeTooltip.rect.top + valueToY(activeTooltip.high, marginTop, plotHeight, glucoseMin, glucoseMax) - 8;
          const openBelow = top - 110 < 0;
          const hourStart = activeTooltip.time;
          const hourEnd = hourStart + HOUR_MS;
          const doseUnits = activeTooltip.hourDoses.reduce((s, d) => s + (Number(d.units) || 0), 0);
          const carbGrams = activeTooltip.hourCarbs.reduce((s, c) => s + (Number(c.carbs) || 0), 0);
          return (
            <div className="fixed z-[200]" style={{ left, top: openBelow ? activeTooltip.rect.bottom + 8 : top, transform: openBelow ? "none" : "translateY(-100%)" }}>
              <div className="stackd-popover rounded-2xl border p-3" style={{ width: tipW, background: "#fdf9f2", borderColor: "#eadccf", boxShadow: "0 8px 28px rgba(63, 56, 48, 0.12), 0 2px 8px rgba(63, 56, 48, 0.06)" }}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">Hourly glucose</p>
              <p className="mt-0.5 text-[11px] font-medium text-white/55">{format(hourStart, "h a")} to {format(hourEnd, "h a")}</p>
              <div className="mt-2 flex items-end justify-between">
                <div>
                  <p className="text-[10px] text-white/40">Range</p>
                  <p className="text-base font-bold text-white">{formatGlucoseReading(activeTooltip.low, activeTooltip.lowQualifier)} to {formatGlucoseReading(activeTooltip.high, activeTooltip.highQualifier)}<span className="ml-1 text-[10px] font-normal text-white/40">{glucoseReadingUnit(activeTooltip.high, activeTooltip.highQualifier)}</span></p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-white/40">Average</p>
                  <p className="text-base font-bold" style={{ color: avgDotColor(activeTooltip.avg, targetLow, targetHigh, gTheme.inRangeColor) }}>{formatGlucose(activeTooltip.avg)}</p>
                </div>
              </div>
              {activeTooltip.tir != null && (
                <div className="mt-2 flex items-center justify-between border-t border-white/8 pt-2">
                  <span className="text-[10px] text-white/40">Time in comfort zone</span>
                  <span className="text-[11px] font-semibold text-white/80">{activeTooltip.tir}%</span>
                </div>
              )}
              {(doseUnits > 0 || carbGrams > 0) && (
                <div className="mt-2 flex flex-wrap gap-1.5 border-t border-white/8 pt-2">
                  {doseUnits > 0 && <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: "rgba(91,101,80,0.10)", color: "#5b6550" }}>{doseUnits.toFixed(doseUnits % 1 ? 1 : 0)}u support</span>}
                  {carbGrams > 0 && <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: "rgba(175,117,27,0.10)", color: "#af751b" }}>{Math.round(carbGrams)}g nourishment</span>}
                </div>
              )}
              </div>
            </div>
          );
        })(),
        document.body
      )}

    </div>
  );
}