// Passive glucose trace. Native scrolling moves the viewport and the dot rides
// the centre of it, gliding along the very cubic the line is drawn from. Where
// no line exists (a genuine gap) it settles onto the nearest real reading, and
// eases back onto the line when the gap ends. The header only ever names a real
// reading, never a value between two. Neither the line nor the forecast captures
// gestures.
import { useCallback, useLayoutEffect, useRef } from "react";
import { nearestEntry, snapToReading, FORECAST_KIND } from "@/lib/graphScrub";
import { monotoneXPath, monotoneXValue } from "@/lib/monotonePath";

const READING_STROKE = "#8c4a28";
const READING_WIDTH = 2.75;
const FORECAST_STROKE = "#AF751B";
const MARKER_INK = "#8C4A28";



/**
 * One path string for a run of points. A run of a single point becomes a
 * zero-length round-capped segment, which paints the dot that lone reading
 * would otherwise not have.
 */
function pathOfRun(points, xOf, yOf) {
  if (!points.length) return "";
  const plotOf = (point) => Number.isFinite(point?.plotValue) ? point.plotValue : point?.value;
  if (points.length === 1) {
    const x = xOf(points[0].time);
    const y = yOf(plotOf(points[0]));
    return `M ${x} ${y} L ${x + 0.01} ${y}`;
  }
  return monotoneXPath(points.map((point) => ({ x: xOf(point.time), y: yOf(plotOf(point)) })));
}

export default function ProjectionOverlay({
  entries = [],
  anchor = null,
  domainStart,
  totalMs,
  chartWidth,
  glucoseChartHeight,
  getGlucoseY,
  // The 24-hour view draws candles instead of a line, and keeps its own taps.
  showReadingLine = true,
  // Bumped by the chart's "Now" control to re-read the scroll position.
  resetSignal = 0,
  onSelectionChange = null,
  scrollContainerRef = null,
}) {
  const markerRef = useRef(null);
  const scaleMarkRef = useRef(null);
  const reportRef = useRef(onSelectionChange);
  reportRef.current = onSelectionChange;

  const xOf = useCallback(
    (time) => ((time - domainStart) / totalMs) * chartWidth,
    [domainStart, totalMs, chartWidth]
  );
  // A point is drawn at its plot position, which sits on the 40 and 400 lines
  // for a reading the sensor reported as LOW or HIGH — never past them.
  const plotOf = (point) => Number.isFinite(point?.plotValue) ? point.plotValue : point?.value;
  const yOf = useCallback((value) => getGlucoseY(value), [getGlucoseY]);

  // ── The line ────────────────────────────────────────────────────────────
  // The received readings, still broken into their own runs at real gaps.
  const readingRuns = [];
  const forecastPoints = [];
  for (const entry of entries) {
    if (entry.kind === FORECAST_KIND) {
      forecastPoints.push(entry);
      continue;
    }
    const run = entry.run ?? 0;
    if (!readingRuns[run]) readingRuns[run] = [];
    readingRuns[run].push(entry);
  }

  const solidPath = showReadingLine
    ? readingRuns.map((run) => pathOfRun(run || [], xOf, yOf)).filter(Boolean).join(" ")
    : "";
  // The dashes leave the newest reading itself, so the two meet on one line.
  const dashedPath = forecastPoints.length && anchor
    ? pathOfRun([anchor, ...forecastPoints], xOf, yOf)
    : "";

  const bandPoints = anchor ? [anchor, ...forecastPoints.filter((p) => Number.isFinite(p.upper) && Number.isFinite(p.lower))] : [];
  const bandY = (value) => yOf(Math.min(400, Math.max(40, Number(value))));
  const upperPath = monotoneXPath(bandPoints.map((p) => ({ x: xOf(p.time), y: bandY(p === anchor ? plotOf(p) : p.upper) })));
  const lowerPath = monotoneXPath([...bandPoints].reverse().map((p) => ({ x: xOf(p.time), y: bandY(p === anchor ? plotOf(p) : p.lower) })));
  const bandPath = bandPoints.length > 1 ? `${upperPath} ${lowerPath.replace(/^M/, "L")} Z` : "";

  // Native scrolling alone drives the dot; nothing here writes a scroll
  // position. On the line it rides the centre and takes its height from the very
  // cubic the path is drawn from, so it glides with the reading and sits exactly
  // on the trace. Where there is no line to ride it settles onto the nearest real
  // reading, and eases back onto the line when the gap ends. Only a real reading
  // is ever reported, so the header never shows an invented value.
  useLayoutEffect(() => {
    const el = scrollContainerRef?.current;
    const readings = entries.filter((entry) => entry.kind !== FORECAST_KIND);
    const forecasts = entries.filter((entry) => entry.kind === FORECAST_KIND);
    const runs = [];
    readings.forEach((entry) => { (runs[entry.run ?? 0] ||= []).push(entry); });
    // The line's own geometry, in the same order and with the same filter the
    // path applies, so sampling it can never disagree with what is drawn.
    const geometryOf = (points) => points
      .map((point) => ({ x: xOf(point.time), y: yOf(plotOf(point)) }))
      .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
    const runGeometry = runs.map((run) => geometryOf(run || []));
    const futureGeometry = geometryOf(anchor ? [anchor, ...forecasts] : []);
    const selectionIndices = new Map(entries.map((entry, index) => [entry, index]));

    // Leaving the line and returning to it takes this long, eased out, so a jump
    // reads as a settle rather than a teleport.
    const SETTLE_MS = 160;
    const settle = (progress) => 1 - Math.pow(1 - Math.min(1, Math.max(0, progress)), 3);

    let shown = null;      // where the dot is painted, in the chart's own pixels
    let from = null;       // where the current settle started
    let settleAt = 0;      // when it started
    let targetKey = null;  // identity of the position being aimed at
    let reported = null;   // last selection published, so a still dot stays quiet
    let rafId = null;

    // Where the dot wants to be, and the real reading the header names.
    const aim = () => {
      const centreX = el ? el.scrollLeft + el.clientWidth / 2 : xOf(anchor?.time);
      const centreTime = anchor && Math.abs(centreX - xOf(anchor.time)) <= 0.5
        ? anchor.time : domainStart + centreX / chartWidth * totalMs;
      const future = Boolean(anchor) && centreTime > anchor.time && forecasts.length > 0;
      if (future) {
        const y = monotoneXValue(futureGeometry, centreX);
        if (y != null) {
          return { x: centreX, y, key: "line", centreTime, entry: nearestEntry(forecasts, centreTime) };
        }
      }
      // A reading counts as on screen only when its own x is inside the view.
      const visibleFrom = el ? el.scrollLeft - 0.5 : -Infinity;
      const visibleTo = el ? el.scrollLeft + el.clientWidth + 0.5 : Infinity;
      const isVisible = (entry) => {
        const x = xOf(entry.time);
        return x >= visibleFrom && x <= visibleTo;
      };
      // The live edge. A resting viewport centres the newest reading, but
      // scrollLeft is a whole number of pixels, so the exact centre can land a
      // hair before that reading's x. An at-or-before snap would then name the
      // PREVIOUS reading while the newest one is drawn a pixel away, and the
      // header would sit one reading behind the current value. Within a minute
      // of the newest point, the newest reading is the one the marker is on.
      const liveEdge = readings.length ? readings[readings.length - 1] : null;
      const snapAt = (time) => {
        if (liveEdge && Number.isFinite(liveEdge.time) && time < liveEdge.time
          && liveEdge.time - time <= 60000) return liveEdge;
        return snapToReading(readings, time, { isVisible });
      };
      // A stretch the line actually covers: ride that same smoothed geometry.
      const runIndex = runs.findIndex((run) => run && run.length
        && centreTime >= run[0].time && centreTime <= run[run.length - 1].time);
      if (runIndex >= 0) {
        const y = monotoneXValue(runGeometry[runIndex], centreX);
        if (y != null) {
          return { x: centreX, y, key: "line", centreTime, entry: snapAt(centreTime) };
        }
      }
      // Nothing drawn here: rest on the nearest real reading rather than in
      // empty space.
      const entry = snapAt(centreTime);
      if (!entry) return null;
      return { x: xOf(entry.time), y: yOf(plotOf(entry)), key: `reading:${entry.time}`, centreTime, entry };
    };

    // One transform write per frame, no React state: the chart itself never
    // re-renders while the viewport moves.
    const paint = (now) => {
      const goal = aim();
      if (!goal) {
        if (markerRef.current) markerRef.current.style.display = "none";
        if (scaleMarkRef.current) scaleMarkRef.current.style.display = "none";
        if (reported) {
          reported = null;
          reportRef.current?.(null);
        }
        return false;
      }
      if (goal.key !== targetKey) {
        // A new place to be: settle there from wherever the dot is now.
        from = shown ? { ...shown } : { x: goal.x, y: goal.y };
        settleAt = now;
        targetKey = goal.key;
      }
      const progress = from ? settle((now - settleAt) / SETTLE_MS) : 1;
      shown = from && progress < 1
        ? { x: from.x + (goal.x - from.x) * progress, y: from.y + (goal.y - from.y) * progress }
        : { x: goal.x, y: goal.y };
      // A reading the sensor reported as LOW or HIGH rests on the boundary
      // line, so the marker itself says which side of the scale it is on.
      const scaleState = goal.entry?.qualifier === "low" || Number(goal.entry?.value) < 40 ? "low"
        : goal.entry?.qualifier === "high" || Number(goal.entry?.value) > 400 ? "high" : null;
      if (markerRef.current) {
        markerRef.current.style.display = "";
        markerRef.current.setAttribute("transform", `translate(${shown.x} ${shown.y})`);
      }
      if (scaleMarkRef.current) {
        scaleMarkRef.current.style.display = scaleState ? "" : "none";
        scaleMarkRef.current.setAttribute("transform", scaleState === "low" ? "scale(1 -1)" : "");
      }
      // Report the reading the dot rests on — its own value, its own time, so
      // the header and its age stay honest — plus the exact centre for zoom
      // anchoring. Only when it changes, so a still dot publishes nothing.
      const signature = `${goal.key}|${goal.entry?.time ?? ""}|${Math.round(goal.centreTime)}`;
      if (signature !== reported) {
        reported = signature;
        reportRef.current?.(goal.entry
          ? { ...goal.entry, centreTime: goal.centreTime, selectionIndex: selectionIndices.get(goal.entry) }
          : null);
      }
      return progress < 1;
    };

    const frame = (now) => {
      rafId = null;
      if (paint(now)) rafId = requestAnimationFrame(frame);
    };
    const schedule = () => {
      if (rafId === null) rafId = requestAnimationFrame(frame);
    };

    paint(performance.now());
    el?.addEventListener("scroll", schedule, { passive: true });
    return () => {
      el?.removeEventListener("scroll", schedule);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [entries, anchor, domainStart, totalMs, chartWidth, xOf, yOf, scrollContainerRef, resetSignal]);

  if (!entries.length) return null;

  return (
    <svg
      className="absolute top-0 left-0"
      style={{ width: chartWidth, height: glucoseChartHeight, pointerEvents: "none", zIndex: 20 }}
      aria-hidden="true"
    >
      {bandPath && <path d={bandPath} fill={FORECAST_STROKE} fillOpacity={0.1} stroke="none" />}
      {solidPath && (
        <path
          d={solidPath}
          fill="none"
          stroke={READING_STROKE}
          strokeWidth={READING_WIDTH}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: "none" }}
        />
      )}

      {dashedPath && (
        <path
          d={dashedPath}
          fill="none"
          stroke={FORECAST_STROKE}
          strokeWidth={2}
          strokeDasharray="5 5"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: "none" }}
        />
      )}

      {dashedPath && <circle cx={xOf(forecastPoints.at(-1).time)} cy={yOf(plotOf(forecastPoints.at(-1)))} r={3.5} fill={FORECAST_STROKE} />}

      {/* One centre marker above the chart layers, with no interaction target. */}
      <g ref={markerRef} style={{ pointerEvents: "none" }}>
        <circle r={9} fill={MARKER_INK} fillOpacity={0.12} />
        <circle r={3.6} fill={MARKER_INK} stroke="#FDF9F2" strokeWidth={1.6} />
        {/* Below-scale / above-scale: a small chevron pointing past the line
            the dot is resting on. */}
        <path ref={scaleMarkRef} d="M -4 -11 L 4 -11 L 0 -16 Z" fill={MARKER_INK} style={{ display: "none" }} />
      </g>
    </svg>
  );
}