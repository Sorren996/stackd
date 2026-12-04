import { useState } from "react";
import BalanceSpectrum from "./BalanceSpectrum";
import DailyBalanceDetailSheet from "./DailyBalanceDetailSheet";
import { RANGE_NEUTRAL_LABEL, getRangeSummaryQualifier } from "@/lib/dailyBalanceState";

// Redesigned Daily Balance section for the home "Today" card.
//
// Preserves the existing Daily Balance value and time breakdown exactly —
// both are computed in ActiveInsulinBanner and passed in. This component only
// adds presentation: a state label, a calm balance spectrum, and a tap
// target that opens the Daily Balance detail sheet.
export default function DailyBalanceSection({
  percentage,
  readingShare = false,
  breakdown,
  isGathering,
  readings,
  targetLow,
  targetHigh,
  loading = false,
  unavailable = false,
  coverage = ''
}) {
  const [open, setOpen] = useState(false);
  const qualifier = getRangeSummaryQualifier(percentage);
  const hasData = percentage != null && Number.isFinite(percentage);
  const displayValue = hasData ? `${Math.round(percentage)}%` : "--";

  return (
    <>
      <button
        type="button"
        onClick={() => hasData && setOpen(true)}
        className="mt-6 block w-full text-left"
        aria-label={readingShare ? "Open readings in your comfort zone detail" : "Open time in your comfort zone detail"}>
        
        <div className="section-label">{readingShare ? "Readings in your comfort zone" : RANGE_NEUTRAL_LABEL}</div>

        <div className="mt-2 flex flex-col items-start gap-1 px-1">
          <span
            className="tabular-nums"
            style={{
              color: "#3a2f28",
              fontSize: isGathering ? 22 : 26,
              fontWeight: 300,
              letterSpacing: "-0.01em",
              lineHeight: 1.1
            }}>
            
            {displayValue}
          </span>
          {hasData && qualifier &&
          <span className="text-sm font-medium leading-snug" style={{ color: "#7a6b5d" }}>
              {qualifier}
            </span>
          }
          {!hasData && isGathering &&
          <span className="text-sm font-medium" style={{ color: "#7a6b5d" }}>
              {loading ? 'Loading today’s saved history…' : unavailable ? 'Saved history unavailable' : 'Waiting for more readings today'}
            </span>
          }
        </div>

        



        

        {hasData && coverage && <p className="mt-2 px-1 text-xs text-muted-foreground hidden">{coverage}</p>}
        {hasData &&
        <>
          <div className="mt-3 px-1">
              <BalanceSpectrum percentage={percentage} />
            </div>
          <p className="mt-1.5 px-1 text-[10px] text-left" style={{ color: "#746959" }}>
              Tap for more info
            </p>
          </>
        }

        














        
      </button>

      <DailyBalanceDetailSheet
        open={open && hasData}
        onClose={() => setOpen(false)}
        coverage={coverage}
        percentage={percentage}
        readingShare={readingShare}
        breakdown={breakdown}
        readings={readings}
        targetLow={targetLow}
        targetHigh={targetHigh} />
      
    </>);

}