import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveHomeGlucoseTrend } from '../glucoseTrend.js';

const now = Date.parse('2026-12-04T04:42:00Z');
const reading = (minutes, value, source = 'dexcom_share') => ({ recorded_at: new Date(now - minutes * 60000).toISOString(), value, source });
const latest = reading(0, 140);
const earlier = [reading(5, 125), reading(10, 110), reading(15, 95)];

test('the initial hero readings are enough to draw an arrow without a sensor trend field', () => {
  assert.equal(resolveHomeGlucoseTrend(latest, [latest, ...earlier], now)?.icon, 'double_up');
});

test('old or duplicated samples cannot supply a direction', () => {
  assert.equal(resolveHomeGlucoseTrend(latest, [latest, earlier[0], earlier[0]], now), null);
  assert.equal(resolveHomeGlucoseTrend(latest, earlier, now + 8 * 60000), null);
});