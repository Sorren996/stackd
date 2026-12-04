import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X, ChevronDown } from 'lucide-react';
import MealWindowChart from '@/components/mealreview/MealWindowChart';
import WindowBalanceChart from '@/components/mealreview/WindowBalanceChart';
import ReviewMeal from '@/components/mealreview/ReviewMeal';
import ReviewTabs from '@/components/mealreview/ReviewTabs';
import ReviewInsulin from '@/components/mealreview/ReviewInsulin';
import ReviewFooter from '@/components/mealreview/ReviewFooter';
import useReviewWindow from '@/components/mealreview/useReviewWindow';
import useLogActions from '@/components/mealreview/useLogActions';
import UndoBar from '@/components/mealreview/UndoBar';
import ChartLogPopover from '@/components/graph/ChartLogPopover';
import MealEditOverlay from '@/components/insulin/MealEditOverlay';
import { clock } from '@/components/mealreview/reviewDisplay';
import '@/components/mealreview/compactReview.css';

export default function MealReviewView({ meals, mealInsight, glucoseReadings, focusMealId, totalUnits, breakdown, estimateAt, basal, doses = [], onEditLog }) {
  const [selected, setSelected] = useState(focusMealId ? 1 : 0);
  const { entries, open, focus, toggle, from, to } = useReviewWindow(meals, mealInsight, focusMealId, selected === 1);
  const [visible, setVisible] = useState(true), now = Date.now(), readings = glucoseReadings || [];
  const [openRow, setOpenRow] = useState(null), [popover, setPopover] = useState(null), [confirmDelete, setConfirmDelete] = useState(false), [editingMeal, setEditingMeal] = useState(null);
  const actions = useLogActions();
  const sheet = useRef(null), scrolled = useRef(false);
  useLayoutEffect(() => { if (selected === 1 && focus && open.includes(focus) && !scrolled.current) { sheet.current?.scrollIntoView({ block: 'start', behavior: 'instant' }); scrolled.current = true; } }, [selected, focus, open]);
  const d = entries[0]?.insight.details, empty = mealInsight?.details;
  // Every food in the window, each once, for the aggregate carb curve.
  const windowCarbs = useMemo(() => {
    const seen = new Set();
    return entries
      .flatMap((e) => e.insight.details.mealGroup?.carbEntries?.length ? e.insight.details.mealGroup.carbEntries : [e.insight.details.meal])
      .filter((food) => {
        if (!food) return false;
        const key = food.id || `${food.consumed_at}-${food.carbs}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }, [entries]);

  const show = (type, item, rect) => { setConfirmDelete(false); setPopover(item ? { type, item, rect } : null); };
  const handlers = useMemo(() => ({
    dose: {
      tap: (item, rect) => show('insulin', item, rect),
      edit: (item) => { setPopover(null); onEditLog?.({ type: 'insulin', item }); },
      remove: (item) => actions.remove([item], 'insulin', 'Dose'),
    },
    basal: {
      tap: (item, rect) => show('insulin', item, rect),
      edit: (item) => { setPopover(null); onEditLog?.({ type: 'insulin', item }); },
      remove: (item) => actions.remove([item], 'insulin', 'Basal'),
    },
    meal: {
      tap: (items, rect) => show('carbs', items[0], rect),
      edit: (items) => { setPopover(null); if (items.length > 1) setEditingMeal(items); else onEditLog?.({ type: 'carbs', item: items[0] }); },
      remove: (items) => actions.remove(items, 'carbs', 'Meal'),
    },
  }), [actions, onEditLog]);

  const popoverEdit = () => {
    if (!popover) return;
    if (popover.type === 'insulin') handlers.dose.edit(popover.item);
    else handlers.meal.edit([popover.item]);
    setPopover(null);
  };
  const popoverDelete = () => {
    if (!popover) return;
    if (popover.type === 'insulin') handlers.dose.remove(popover.item);
    else handlers.meal.remove([popover.item]);
    setConfirmDelete(false);
    setPopover(null);
  };

  return <section ref={sheet} className="mr-sheet" aria-label="Right now"><header className="mr-header"><div className="mr-auto"><small>At a glance</small><h2 style={{ fontFamily: 'var(--font-display)', fontSize: 24, textTransform: 'none', letterSpacing: 0 }}>Right now</h2></div>
    <button type="button" className="mr-close" onClick={() => { setSelected(0); setOpenRow(null); setVisible(v => !v); }} aria-expanded={visible} aria-label={visible ? 'Close Right now' : 'Open Right now'}>{visible ? <X size={16} /> : <ChevronDown size={16} />}</button></header>
    {visible && <><ReviewTabs selected={selected} setSelected={(next) => { setOpenRow(null); setSelected(next); }}
      insulin={<ReviewInsulin visible={selected === 0} totalUnits={totalUnits} breakdown={breakdown} estimateAt={estimateAt} basal={basal} doses={doses} actions={handlers} openRow={openRow} setOpenRow={setOpenRow} />}
      meal={entries.length ? <><p className="mr-text" style={{ margin: '8px 0' }}>Review window: {clock(from)} to {clock(to)}</p>
        <MealWindowChart glucoseReadings={readings} from={from} to={to} now={now} targetLow={d.targetLow} targetHigh={d.targetHigh} markers={entries} startValue={entries.at(-1).insight.details.glucoseValue}
          onMarkerTap={(m, rect) => handlers.meal.tap(m.insight.details.mealGroup?.carbEntries || [], rect)}
          onMarkerLongPress={(m, rect) => show('carbs', m.insight.details.mealGroup?.carbEntries?.[0] || null, rect)} />
        <WindowBalanceChart carbEntries={windowCarbs} doses={doses} from={from} to={to} now={now} />
        {entries.map(entry => <ReviewMeal key={entry.id} entry={entry} open={open.includes(entry.id)} onToggle={() => toggle(entry.id)} readings={readings} now={now} actions={handlers} openRow={openRow} setOpenRow={setOpenRow} />)}
        <ReviewFooter entries={entries} /></> :
        <div className="mr-empty">{empty?.noActiveMeal ? 'No meal to review yet.' : mealInsight && !empty?.meal ? <><b>{mealInsight.value}</b><p>Add your insulin-to-carb ratio and sensitivity in Settings to see meal balance.</p></> : <><b>Meal review is gathering</b><p>Once your most recent nourishment and support are in, the review opens here.</p></>}</div>} /></>}

    {popover && <ChartLogPopover activeMarker={popover} activeInsulinBreakdown={breakdown} confirmDelete={confirmDelete}
      onConfirmDeleteChange={setConfirmDelete} onEdit={popoverEdit} onDelete={popoverDelete} onClose={() => setPopover(null)} />}
    {editingMeal && <MealEditOverlay entries={editingMeal} onClose={() => setEditingMeal(null)} />}
    <UndoBar message={actions.pending ? `${actions.pending.label} removed` : null} onUndo={actions.undo} onDismiss={actions.dismiss} />
  </section>;
}