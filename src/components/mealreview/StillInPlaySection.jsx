import AbsorptionProgressCurve from "@/components/rightnow/AbsorptionProgressCurve";
import { MR } from "./mealReviewTheme";

export default function StillInPlaySection({ tooEarly, absorbed, total, progress, aside, details, curve }) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0));
  return (
    <section className="space-y-2" style={{ fontSize: 12, lineHeight: 1.55, color: MR.sec }}>
      <p>{aside}</p>
      {!tooEarly && (
        <>
          <div className="overflow-hidden rounded-full" style={{ height: 6, background: MR.track }} aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: MR.tan }} />
          </div>
          <p className="tabular-nums">{absorbed} of {total} g absorbed · {details.pct}% processed · {details.gPerHour} g/hour</p>
          <AbsorptionProgressCurve {...curve} />
        </>
      )}
      {details.reconciliation && <p>{details.reconciliation}</p>}
      {details.scopedStats && <p>{details.scopedStats}</p>}
      {details.scopedNumbers && <p>{details.scopedNumbers}</p>}
      {details.windowLeftLabel && <p>{details.windowLeftLabel}</p>}
      {details.learnedTiming && details.timingCaption && <p>{details.timingCaption} Your future estimates include this.</p>}
    </section>
  );
}