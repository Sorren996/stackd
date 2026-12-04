import ReviewDisclosure from '@/components/mealreview/ReviewDisclosure';
import SwipeRow from '@/components/mealreview/SwipeRow';
import LongPressMenu from '@/components/mealreview/LongPressMenu';
import { deriveSpeedClass } from '@/lib/mealModelResolution';
import { formatGlucoseReading, glucoseReadingUnit } from '@/lib/glucoseUnits';
import ReviewDetail from '@/components/mealreview/ReviewDetail';
import { clock } from '@/components/mealreview/reviewDisplay';

export default function ReviewMeal({ entry, open, onToggle, readings, now, actions, openRow, setOpenRow }) {
  const d = entry.insight.details, foods = d.mealGroup?.carbEntries || [d.meal];
  const speeds = [...new Set(foods.map((f) => f.speed_class || deriveSpeedClass(f)))];
  const speed = speeds.length === 1 ? (speeds[0] === 'high_fat' ? 'slow' : speeds[0]) : 'mixed';
  const qualifier = readings.find((r) => Date.parse(r.recorded_at) === d.peakOutcomeTime && Number(r.value) === entry.peakOutcome)?.value_qualifier;
  const peak = Number.isFinite(entry.peakOutcome) ? formatGlucoseReading(entry.peakOutcome, qualifier) : '—';
  // Only real saved records can be rewritten or removed; the group's own
  // entries are the record this card stands for.
  const records = (d.mealGroup?.carbEntries || []).filter((food) => food?.id);
  const edit = () => records.length && actions.meal.edit(records);
  const remove = () => records.length && actions.meal.remove(records);

  return (
    <SwipeRow open={openRow === entry.id} onOpenChange={(next) => setOpenRow(next ? entry.id : null)}
      onEdit={edit} onDelete={remove}>
      <LongPressMenu label={entry.name} onEdit={edit} onDelete={remove}>
        <ReviewDisclosure open={open} onToggle={onToggle} heading={<>
          <span className="mr-title"><b>{entry.name}</b><small>{clock(entry.time)} · {entry.carbs} g, {speed}</small></span>
          <span className="mr-peak" aria-label={peak === '—' ? 'Peak not available yet' : `Peak ${peak} ${glucoseReadingUnit(entry.peakOutcome, qualifier)}`}><span className="mr-number">{peak}</span><small>Peak</small></span>
          <span className="sr-only">Edit and delete are available.</span>
        </>}><ReviewDetail entry={entry} now={now} /></ReviewDisclosure>
      </LongPressMenu>
    </SwipeRow>
  );
}