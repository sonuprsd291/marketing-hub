import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLimits, clampBudget, pacingFactor, changeSize, weeklyCap, DEFAULT_LIMITS } from '../lib/paid-limits.ts';

test('limits: defaults, clamping and switches the action may not use', () => {
  assert.deepEqual(parseLimits('garbage'), DEFAULT_LIMITS);
  const l = parseLimits(JSON.stringify({ budgetMaxPct: 500, maxPausesPerWeek: -3, modes: { budget_change: { live: true }, create_ad: { approve: true, live: true }, add_negatives: { live: true } } }));
  assert.equal(l.budgetMaxPct, 100);
  assert.equal(l.maxPausesPerWeek, 0);
  assert.deepEqual(l.modes.budget_change, { approve: false, live: false });
  assert.deepEqual(l.modes.create_ad, { approve: false, live: false });
  assert.deepEqual(l.modes.add_negatives, { approve: true, live: true });
});
test('budget clamp and pacing factor', () => {
  assert.equal(clampBudget(1000, 2000, 20), 1200);
  assert.equal(clampBudget(1000, 100, 20), 800);
  assert.equal(clampBudget(1000, 1100, 20), 1100);
  assert.equal(pacingFactor(150000, 100000, 20, true), 0.8);
  assert.equal(pacingFactor(110000, 100000, 20, true), 0.909);
  assert.equal(pacingFactor(50000, 100000, 20, true), 1.2);
  assert.equal(pacingFactor(0, 100000, 20, true), 1);
});
test('weekly caps count terms for keyword actions', () => {
  assert.equal(changeSize('add_negatives', { terms: [1, 2, 3] }), 3);
  assert.equal(changeSize('pause_ad', {}), 1);
  assert.equal(weeklyCap(DEFAULT_LIMITS, 'add_keywords'), 20);
});
