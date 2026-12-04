// Verification for the window's carbs-versus-insulin view.
// Bundled with esbuild (alias @ -> src) and run in node.
import { buildWindowBalance } from '@/lib/mealWindowBalance';
import { timingPicture } from '@/components/mealreview/reviewDisplay';

const MINUTE = 60000;
const BASE = Date.parse('2026-12-04T12:00:00Z');
const at = (offsetMin) => new Date(BASE + offsetMin * MINUTE).toISOString();
const meal = (id, offsetMin, carbs, profile = 'medium') => ({ id, food_name: id, carbs, absorption_profile: profile, consumed_at: at(offsetMin) });
const dose = (id, offsetMin, units) => ({ id, insulin_type: 'Humalog', units, administered_at: at(offsetMin) });
const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' });
const firstNonZero = (points, key) => {
  const hit = points.find((p) => p[key] > 1e-12);
  return hit ? hit.t : null;
};

function report(name, balance, carbEvents, doseEvents) {
  console.log(`\n=== ${name} ===`);
  const carbFirst = firstNonZero(balance.points, 'carbs');
  const insFirst = firstNonZero(balance.points, 'insulin');
  console.log('first carb sample :', carbFirst ? `${clock(carbFirst)} (${((carbFirst - balance.start) / MINUTE).toFixed(0)} min into window)` : 'none');
  console.log('first insulin sample:', insFirst ? `${clock(insFirst)} (${((insFirst - balance.start) / MINUTE).toFixed(0)} min into window)` : 'none');
  console.log('crossing          :', balance.crossing ? `${clock(balance.crossing.t)} at ${((balance.crossing.t - balance.start) / MINUTE).toFixed(1)} min, height ${balance.crossing.value.toFixed(4)}` : 'none');
  console.log('fill span         :', balance.fillFrom >= 0 ? `index ${balance.fillFrom} -> ${balance.fillTo}` : 'none');
  const problems = [];
  for (const e of carbEvents) {
    const drawn = balance.points.filter((p) => p.carbs > 1e-12);
    const earliest = drawn.length ? drawn[0].t : null;
    if (earliest != null && earliest < e.time) problems.push(`carb curve drawn before meal ${e.id}`);
  }
  for (const e of doseEvents) {
    const drawn = balance.points.filter((p) => p.insulin > 1e-12);
    const earliest = drawn.length ? drawn[0].t : null;
    if (earliest != null && earliest < e.time) problems.push(`insulin curve drawn before dose ${e.id}`);
  }
  console.log('draw-before-event :', problems.length ? problems.join(', ') : 'none');
  return problems.length;
}

// ── Case A: three meals, three doses ────────────────────────────────────────
const mealsA = [meal('oats', 0, 55, 'medium'), meal('sandwich', 210, 45, 'fast'), meal('pasta', 420, 70, 'slow')];
const dosesA = [dose('d1', -10, 6), dose('d2', 215, 4), dose('d3', 430, 7)];
const balA = buildWindowBalance({ carbEntries: mealsA, doses: dosesA, from: BASE, to: BASE + 600 * MINUTE });
let failures = report('A · three meals, three doses', balA, mealsA, dosesA);

// ── Case B: prebolus, insulin starts before carbs ───────────────────────────
const mealsB = [meal('toast', 20, 60, 'fast')];
const dosesB = [dose('pre', 0, 6)];
const balB = buildWindowBalance({ carbEntries: mealsB, doses: dosesB, from: BASE, to: BASE + 300 * MINUTE });
failures += report('B · prebolus 20 min ahead', balB, mealsB, dosesB);
const insB = firstNonZero(balB.points, 'insulin');
const carbB = firstNonZero(balB.points, 'carbs');
console.log('insulin starts before carbs:', insB != null && carbB != null && insB < carbB);

// ── Case C: single meal, single dose — must read like the per-meal card ─────
const mealC = meal('rice', 0, 60, 'medium');
const doseC = dose('dc', 0, 6);
const balC = buildWindowBalance({ carbEntries: [mealC], doses: [doseC], from: BASE, to: BASE + 300 * MINUTE });
failures += report('C · one meal, one dose', balC, [mealC], [doseC]);
const card = timingPicture({
  meal: { ...mealC, time: BASE },
  mealGroup: { carbEntries: [mealC], doses: [doseC] },
}, undefined, BASE + 300 * MINUTE);
const cardCarbPeakMin = card.curves[0].offset;
const cardInsPeakMin = card.curves[1].offset;
const winCarbPeakMin = (balC.points[balC.peakIndex].t - BASE) / MINUTE;
const winInsPeak = balC.points.reduce((best, p) => (p.insulin > best.insulin ? p : best), balC.points[0]);
const winInsPeakMin = (winInsPeak.t - BASE) / MINUTE;
console.log('per-meal card peaks:', { carbs: cardCarbPeakMin, insulin: cardInsPeakMin });
console.log('window view peaks  :', { carbs: winCarbPeakMin, insulin: winInsPeakMin });
console.log('same carb peak     :', Math.abs(cardCarbPeakMin - winCarbPeakMin) <= 3);
console.log('same insulin peak  :', Math.abs(cardInsPeakMin - winInsPeakMin) <= 3);

// The single-meal aggregate must be the meal's own curve, only rescaled.
const own = card.curves[0].points;
const ratios = balC.points
  .filter((p) => p.carbs > 1e-9)
  .slice(0, 12)
  .map((p) => {
    const match = own.find((o) => Math.abs(o.t - p.t) < 1000);
    return match && match.v > 1e-9 ? p.carbs / match.v : null;
  })
  .filter((v) => v != null);
const spread = Math.max(...ratios) - Math.min(...ratios);
console.log('shape matches card :', ratios.length > 4 && spread < 1e-6, `(spread ${spread.toExponential(2)})`);

// ── Edge cases ──────────────────────────────────────────────────────────────
const carbsOnly = buildWindowBalance({ carbEntries: mealsA, doses: [], from: BASE, to: BASE + 600 * MINUTE });
console.log('\ncarbs only  → crossing:', carbsOnly.crossing, '| fill:', carbsOnly.fillFrom, '| insulin points zero:', carbsOnly.points.every((p) => p.insulin === 0));
const dosesOnly = buildWindowBalance({ carbEntries: [], doses: dosesA, from: BASE, to: BASE + 600 * MINUTE });
console.log('doses only  → crossing:', dosesOnly.crossing, '| fill:', dosesOnly.fillFrom, '| carb points zero:', dosesOnly.points.every((p) => p.carbs === 0));

// Crossing outside the window: a slow big meal with a small early dose, window
// closed before the curves meet.
const balOut = buildWindowBalance({
  carbEntries: [meal('big', 0, 120, 'slow')],
  doses: [dose('small', 0, 1)],
  from: BASE,
  to: BASE + 60 * MINUTE,
});
console.log('window closed early → crossing:', balOut.crossing, '| fill:', balOut.fillFrom);

console.log('\nfailures:', failures);