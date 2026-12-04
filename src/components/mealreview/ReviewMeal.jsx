import {useId} from 'react';
import {ChevronDown} from 'lucide-react';
import {deriveSpeedClass} from '@/lib/mealModelResolution';
import {formatGlucoseReading,glucoseReadingUnit} from '@/lib/glucoseUnits';
import ReviewDetail from '@/components/mealreview/ReviewDetail';
import {clock} from '@/components/mealreview/reviewDisplay';
export default function ReviewMeal({entry,open,onToggle,readings,now}) {
  const id=useId(), d=entry.insight.details, foods=d.mealGroup?.carbEntries || [d.meal];
  const speeds=[...new Set(foods.map(f=>f.speed_class || deriveSpeedClass(f)))];
  const speed=speeds.length===1?(speeds[0]==='high_fat'?'slow':speeds[0]):'mixed';
  const qualifier=readings.find(r=>Date.parse(r.recorded_at)===d.peakOutcomeTime && Number(r.value)===entry.peakOutcome)?.value_qualifier;
  const peak=Number.isFinite(entry.peakOutcome)?formatGlucoseReading(entry.peakOutcome,qualifier):'—';
  return <article className="mr-meal"><button type="button" className="mr-row" aria-controls={id} aria-expanded={open} onClick={onToggle}>
    <span className="mr-title"><b>{entry.name}</b><small>{clock(entry.time)} · {entry.carbs} g, {speed}</small></span>
    <span className="mr-peak" aria-label={peak==='—'?'Peak not available yet':`Peak ${peak} ${glucoseReadingUnit(entry.peakOutcome,qualifier)}`}><span className="mr-number">{peak}</span><small>Peak</small></span>
    <ChevronDown aria-hidden size={15} style={{transform:open?'rotate(180deg)':undefined}}/></button>
    <div id={id} hidden={!open}>{open && <ReviewDetail entry={entry} now={now}/>}</div></article>;
}