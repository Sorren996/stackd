import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInputs, projectGlucose } from '../insightEngine.ts';

const now = Date.parse('2026-12-04T04:42:00Z');
const at = minutes => new Date(now - minutes * 60000).toISOString();
const readings = [0, 5, 10, 15].map(minutes => ({ recorded_at: at(minutes), value: 140 - minutes, source: 'dexcom_share' }));
const meals = [15, 40].map(minutes => ({ consumed_at: at(minutes), carbs: 35, absorption_profile: 'medium' }));
const doses = [12, 30, 50, 75].map(minutes => ({ administered_at: at(minutes), units: 1, insulin_type: 'NovoLog' }));
const settings = { insulin_sensitivity_mgdl_per_unit: 45, meal_insulin_units_per_5g: 0.5 };
const project = (rows, plan = settings) => projectGlucose(normalizeInputs(rows, meals, doses, plan, now));

test('two overlapping meals and four active doses draw the full band', () => {
  const result = project(readings);
  assert.equal(result.dataQuality.activeMealCount, 2);
  assert.equal(result.dataQuality.activeDoseCount, 4);
  assert.equal(result.abstained, false);
  assert.equal(result.trajectory.length, 25);
  assert.equal(result.trajectory.at(-1).min_offset, 120);
  assert.ok(result.trajectory.every(p => [p.value, p.lower, p.upper].every(Number.isFinite)));
});

test('a gap in the newest trace, too few samples, or no calibration withholds a forecast', () => {
  const gap = [readings[0], { ...readings[1], recorded_at: at(25) }, { ...readings[2], recorded_at: at(30) }];
  assert.match(project(gap).abstainReason, /gap/i);
  assert.ok(project(readings.slice(0, 2)).abstained);
  assert.ok(project(readings, {}).abstained);
});