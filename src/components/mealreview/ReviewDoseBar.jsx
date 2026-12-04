import { useReducedMotion } from 'framer-motion';
import { formatRemaining } from '@/lib/remainingInsulin';
import { clock, number } from '@/components/mealreview/reviewDisplay';
import SwipeRow from '@/components/mealreview/SwipeRow';
import LongPressMenu from '@/components/mealreview/LongPressMenu';

export default function ReviewDoseBar({ dose, visible, open, onOpenChange, onTap, onEdit, onDelete }) {
  const reduced = useReducedMotion();
  const pct = Math.min(100, Math.max(0, Math.round(100 * dose.iob / dose.units)));
  const minutes = Math.ceil(dose.timingInfo.remainingMin);
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
  const name = `${dose.type} ${number(dose.units)} units`;
  const label = `${name} logged at ${clock(dose.time)}. ${formatRemaining(dose.iob)} remaining, ${pct} percent. Edit and delete are available.`;

  return (
    <SwipeRow open={open} onOpenChange={onOpenChange} onEdit={onEdit} onDelete={onDelete}>
      <LongPressMenu label={name} onEdit={onEdit} onDelete={onDelete}>
        <button type="button" className="mr-doserow" aria-label={label}
          onClick={(e) => onTap?.(e.currentTarget.getBoundingClientRect())}>
          <span className="mr-line">
            <span><strong>{name}</strong> logged, {clock(dose.time)}</span>
            <b>{formatRemaining(dose.iob)} remaining</b>
          </span>
          <span className="mr-barline">
            <span className="mr-bar">
              <span style={{ width: `${pct}%`, animation: visible && !reduced ? 'review-fill-in .4s ease-out both' : 'none' }} />
            </span>
            <span className="mr-pct">{pct}%</span>
          </span>
          <span className="mr-note" style={{ display: 'block' }}>{dose.statusLabel} · clears in {duration}</span>
        </button>
      </LongPressMenu>
    </SwipeRow>
  );
}