import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isMealReviewSettled, settleMealReview, REVIEWED } from '@/lib/mealReviewState';
import { formatRemaining } from '@/lib/remainingInsulin';
import { number } from '@/components/mealreview/reviewDisplay';
export default function ReviewFooter({ entries }) {
  const client = useQueryClient(), [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState([]);
  const pending = entries.filter(e => e.mealId && !saved.includes(e.mealId) && !isMealReviewSettled(e.insight.details.mealGroup?.carbEntries?.[0] || e.insight.details.meal));
  async function resolve() { if (busy) return; setBusy(true); setError(''); try { for (const e of pending) { await settleMealReview(e.mealId, REVIEWED); setSaved(s => [...s, e.mealId]); } } catch { setError('That did not save. Please try again.'); } finally { await client.invalidateQueries({ queryKey: ['carb-entries'] }); setBusy(false); } }
  return <footer>{entries.length > 1 && <p className="mr-total">{entries.length} meals · {number(entries.reduce((n, e) => n + (e.insight.details.mealGroup?.carbs ?? e.carbs), 0))} g carbs · {number(entries.reduce((n, e) => n + (e.insight.details.loggedTotalUnits || 0), 0))}u logged · {formatRemaining(entries[0].insight.details.activeIOB)} active insulin</p>}
    {error && <p role="alert" className="mr-note">{error}</p>}{pending.length > 0 ? <button className="mr-resolve" disabled={busy} onClick={resolve}>{busy ? 'Saving…' : 'Mark as resolved'}</button> : <p className="mr-text" role="status">Review resolved.</p>}
    <p className="mr-note">Worked out from the ratios you entered from your care team. Stackd does not recommend doses.</p></footer>;
}