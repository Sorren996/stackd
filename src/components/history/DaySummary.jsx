import { GLUCOSE_STATUS_COLORS } from "@/lib/glucoseStatus";
import { formatDuration } from "@/lib/dayRecapMetrics";
import { formatGlucose, glucoseUnitLabel, formatGlucoseReading, glucoseReadingUnit } from "@/lib/glucoseUnits";

function Metric({ label, value, unit, accent }) {
  return (
    <div
      className="rounded-2xl border px-3.5 py-3"
      style={{
        background: "#f7f1e8",
        borderColor: "#eadccf",
        boxShadow: "0 2px 12px rgba(63, 56, 48, 0.06)",
      }}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "#746959" }}>{label}</p>
      <p className="mt-0.5 text-base font-bold" style={{ color: accent || "#3f3830" }}>
        {value}
        {unit && <span className="ml-0.5 text-[10px] font-medium" style={{ color: "#746959" }}>{unit}</span>}
      </p>
    </div>
  );
}

export default function DaySummary({ metrics, daySummary, manualCount, hasCGM, targetLow, targetHigh }) {
  // No glucose at all
  if (!metrics.hasData && manualCount === 0) {
    return (
      <div
        className="rounded-2xl border px-4 py-5 text-center"
        style={{
          background: "#fdf9f2",
          borderColor: "#eadccf",
          boxShadow: "0 2px 12px rgba(63, 56, 48, 0.06)",
        }}
      >
        <p className="text-sm font-medium text-white/55">No glucose data for this day</p>
      </div>
    );
  }

  // Manual-only day (no CGM data — only intentional, user-entered readings)
  if (!hasCGM && manualCount > 0) {
    // A single manual reading can't show a trend — avoid duplicating the same
    // value as both "Highest" and "Lowest". Show the reading + an honest note.
    if (manualCount === 1) {
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-4xl font-black" style={{ color: "#3f3830" }}>{formatGlucose(metrics.avg)}</span>
            <span className="text-xs font-medium" style={{ color: "#746959" }}>{glucoseUnitLabel()}</span>
            <span
              className="ml-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
              style={{ background: "#f7f1e8", borderColor: "#eadccf", color: "#6b6153" }}
            >
              1 manual reading
            </span>
          </div>
          <p className="text-[12px] leading-relaxed" style={{ color: "#746959" }}>
            Not enough readings for a daily trend. Log a few more throughout the day to see how your flow takes shape.
          </p>
        </div>
      );
    }
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-4xl font-black" style={{ color: "#3f3830" }}>{formatGlucose(metrics.avg)}</span>
          <span className="text-xs font-medium" style={{ color: "#746959" }}>{glucoseUnitLabel()}</span>
          <span
            className="ml-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
            style={{ background: "#f7f1e8", borderColor: "#eadccf", color: "#6b6153" }}
          >
            {manualCount} manual {manualCount === 1 ? "reading" : "readings"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Metric label="Highest" value={formatGlucoseReading(metrics.max, metrics.maxQualifier)} unit={glucoseReadingUnit(metrics.max, metrics.maxQualifier)} accent={GLUCOSE_STATUS_COLORS.high} />
          <Metric label="Lowest" value={formatGlucoseReading(metrics.min, metrics.minQualifier)} unit={glucoseReadingUnit(metrics.min, metrics.minQualifier)} accent={GLUCOSE_STATUS_COLORS.low} />
        </div>
      </div>
    );
  }

  // CGM day — TIR and average come from the SAME raw readings the graph
  // plots (via computeDayGlucoseMetrics → computeDayTirPercent), using the
  // user's current target range. We deliberately do NOT use the pre-aggregated
  // daySummary.glucose values here: those are stored DailySummary records that
  // go stale when the target range changes or late readings arrive, which is
  // what caused the journal day to show 100% while the graph showed
  // out-of-range points and the Rhythms view showed a different value.
  const avg = metrics.avg;
  const tir = metrics.tir;

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <span className="text-4xl font-black text-white">{formatGlucose(avg)}</span>
          <p className="text-[10px] font-medium text-white/40">{glucoseUnitLabel()} average</p>
        </div>
        <div className="text-right">
          <span className="text-4xl font-black" style={{ color: "#5b6550" }}>{tir}%</span>
          <p className="text-[10px] font-medium text-white/40">in your comfort zone</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Metric label="Highest" value={formatGlucoseReading(metrics.max, metrics.maxQualifier)} unit={glucoseReadingUnit(metrics.max, metrics.maxQualifier)} accent={GLUCOSE_STATUS_COLORS.high} />
        <Metric label="Lowest" value={formatGlucoseReading(metrics.min, metrics.minQualifier)} unit={glucoseReadingUnit(metrics.min, metrics.minQualifier)} accent={GLUCOSE_STATUS_COLORS.low} />
        <Metric label="Above range" value={formatDuration(metrics.aboveMs)} accent={GLUCOSE_STATUS_COLORS.high} />
        <Metric label="Below range" value={formatDuration(metrics.belowMs)} accent={GLUCOSE_STATUS_COLORS.low} />
      </div>
      {manualCount > 0 && (
        <p className="text-[11px] font-medium text-white/40">
          Plus {manualCount} manual {manualCount === 1 ? "reading" : "readings"}
        </p>
      )}
    </div>
  );
}