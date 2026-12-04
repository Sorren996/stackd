import ReviewDisclosure from '@/components/mealreview/ReviewDisclosure';
import {deriveSpeedClass} from '@/lib/mealModelResolution';
import {formatGlucoseReading,glucoseReadingUnit} from '@/lib/glucoseUnits';
import ReviewDetail from '@/components/mealreview/ReviewDetail';
import {clock} from '@/components/mealreview/reviewDisplay';
export default function ReviewMeal({entry,open,onToggle,readings,now}) {
  const d=entry.insight.details, foods=d.mealGroup?.carbEntries || [d.meal];
  const speeds=[...new Set(foods.map(f=>f.speed_class || deriveSpeedClass(f)))];
  const speed=speeds.length===1?(speeds[0]==='high_fat'?'slow':speeds[0]):'mixed';
  const qualifier=readings.find(r=>Date.parse(r.recorded_at)===d.peakOutcomeTime && Number(r.value)===entry.peakOutcome)?.value_qualifier;
  const peak=Number.isFinite(entry.peakOutcome)?formatGlucoseReading(entry.peakOutcome,qualifier):'—';
  return <ReviewDisclosure open={open} onToggle={onToggle} heading={<>
    <span className="mr-title"><b>{entry.name}</b><small>{clock(entry.time)} · {entry.carbs} g, {speed}</small></span>
    <span className="mr-peak" aria-label={peak==='—'?'Peak not available yet':`Peak ${peak} ${glucoseReadingUnit(entry.peakOutcome,qualifier)}`}><span className="mr-number">{peak}</span><small>Peak</small></span>
    </>}><ReviewDetail entry={entry} now={now}/></ReviewDisclosure>;
}