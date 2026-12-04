import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { base44 } from '@/api/base44Client';
import { markProjectionInputsChanged } from '@/lib/projection/projectionStaleness';

const ENTITY = { insulin: 'InsulinDose', carbs: 'CarbEntry' };
const DOSE_KEYS = ['insulin_type', 'units', 'administered_at', 'notes', 'meal_units', 'correction_units', 'classification'];
const CARB_KEYS = ['food_name', 'carbs', 'fat_grams', 'protein_grams', 'serving_amount', 'glycemic_index',
  'absorption_profile', 'speed_class', 'dual_wave', 'consumed_at', 'is_custom', 'is_rescue_carb', 'classification',
  'classification_reasoning', 'notes', 'reminder_at', 'reminder_state', 'review_state', 'reviewed_at', 'review_opened_at'];

const pick = (record, keys) => keys.reduce((out, key) => {
  if (record[key] !== undefined && record[key] !== null) out[key] = record[key];
  return out;
}, {});

// Removing a log rebuilds every surface that reads it (insulin on board, the
// per-dose bars, the basal block and the projection). The removed values are
// kept in memory so Undo can write the same record back.
export default function useLogActions() {
  const client = useQueryClient(), [pending, setPending] = useState(null), timer = useRef(0);

  const refresh = (type) => {
    client.invalidateQueries({ queryKey: type === 'insulin' ? ['insulin-doses'] : ['carb-entries'] });
    client.invalidateQueries({ queryKey: type === 'insulin' ? ['insulin-doses', 'graph'] : ['carb-entries', 'graph'] });
    if (type === 'insulin') client.invalidateQueries({ queryKey: ['split-plans'] });
    markProjectionInputsChanged();
  };

  async function remove(records, type, label) {
    const list = (records || []).filter((record) => record?.id);
    if (!list.length) return;
    try {
      const entity = base44.entities[ENTITY[type]];
      await Promise.all(list.map((record) => entity.delete(record.id)));
      refresh(type);
      clearTimeout(timer.current);
      setPending({
        type,
        label: label || (type === 'insulin' ? 'Dose' : 'Meal'),
        payloads: list.map((record) => pick(record, type === 'insulin' ? DOSE_KEYS : CARB_KEYS)),
      });
    } catch (error) {
      console.error('Unable to remove log', error);
      toast.error('That did not remove. Please try again.');
    }
  }

  async function undo() {
    const snapshot = pending;
    if (!snapshot) return;
    clearTimeout(timer.current);
    setPending(null);
    try {
      const entity = base44.entities[ENTITY[snapshot.type]];
      await Promise.all(snapshot.payloads.map((payload) => entity.create(payload)));
      refresh(snapshot.type);
    } catch (error) {
      console.error('Unable to restore log', error);
      toast.error('That did not come back. Please log it again.');
    }
  }

  return { pending, remove, undo, dismiss: () => { clearTimeout(timer.current); setPending(null); } };
}