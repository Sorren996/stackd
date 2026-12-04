import { useState } from 'react';
import LogInsulinForm from '@/components/forms/LogInsulinForm';
import SwipeRow from '@/components/mealreview/SwipeRow';
import LongPressMenu from '@/components/mealreview/LongPressMenu';
import { clock, number } from '@/components/mealreview/reviewDisplay';

function BasalRow({ dose, open, onOpenChange, onTap, onEdit, onDelete }) {
  const name = `${dose.insulin_type} ${number(Number(dose.units))}u`;
  const time = clock(Date.parse(dose.administered_at));
  return (
    <SwipeRow open={open} onOpenChange={onOpenChange} onEdit={onEdit} onDelete={onDelete}>
      <LongPressMenu label={name} onEdit={onEdit} onDelete={onDelete}>
        <button type="button" className="mr-row"
          aria-label={`Basal ${name} logged at ${time}. Edit and delete are available.`}
          onClick={(e) => onTap?.(e.currentTarget.getBoundingClientRect())}>
          <span className="mr-line" style={{ width: '100%' }}>
            <span><strong>{name}</strong> · {time}</span>
          </span>
        </button>
      </LongPressMenu>
    </SwipeRow>
  );
}

export default function ReviewBasal({ basal, actions, openRow, setOpenRow }) {
  const [logging, setLogging] = useState(false);
  const doses = [...(basal?.doses || [])].slice(-3).reverse();

  return (
    <section className="mr-section">
      <h3 className="mr-label">Basal · background</h3>
      {doses.length ? doses.map((dose) => (
        <BasalRow key={dose.id} dose={dose}
          open={openRow === dose.id}
          onOpenChange={(next) => setOpenRow(next ? dose.id : null)}
          onTap={(rect) => actions.basal.tap(dose, rect)}
          onEdit={() => actions.basal.edit(dose)}
          onDelete={() => actions.basal.remove(dose)} />
      )) : <p className="mr-text" style={{ marginTop: 8 }}>No basal currently logged</p>}
      <p className="mr-note" style={{ marginTop: 6 }}>Not counted in the total above.</p>
      {!doses.length && (
        <button type="button" className="mr-link" onClick={() => setLogging(true)}>Log basal</button>
      )}
      {logging && <LogInsulinForm open basalOnly onClose={() => setLogging(false)} />}
    </section>
  );
}