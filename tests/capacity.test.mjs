/**
 * Doodle World — capacity acceptance tests (spec §9, §24 Test 3).
 * Verifies the FIFO 30-character product rule and the critical reliability
 * rule: no removal before a successful add; failures never evict.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCapacityState, registerAdd, registerRemove, remainingCapacity,
  capacitySnapshot, simulateSequence, CAPACITY_MAX,
} from '../app/src/world/capacityManager.js';

test('capacity lock: state can only be created with exactly 30', () => {
  assert.equal(createCapacityState().max, CAPACITY_MAX);
  assert.throws(() => createCapacityState(50), /locked product rule/);
  assert.throws(() => createCapacityState(10), /locked product rule/);
});

test('drawings 1–30 all remain (spec §9.4)', () => {
  const { state, removed, present } = simulateSequence(30);
  assert.equal(state.order.length, 30);
  assert.deepEqual(removed, []);
  assert.deepEqual(present, Array.from({ length: 30 }, (_, i) => `c${i + 1}`));
});

test('drawing 31 replaces character 1; drawing 32 replaces character 2 (spec §9.4)', () => {
  const { state, removed, present } = simulateSequence(31);
  assert.deepEqual(removed, ['c1']);
  assert.equal(state.order.length, 30);
  assert.equal(state.order[0], 'c2');
  assert.ok(present.includes('c31'));
  assert.ok(!present.includes('c1'));

  const s2 = simulateSequence(33);
  assert.deepEqual(s2.removed, ['c1', 'c2', 'c3']);
  assert.equal(s2.state.order[0], 'c4');
});

test('world always holds exactly 30 after overflow (spec §9.2)', () => {
  const { state } = simulateSequence(31);
  assert.equal(state.order.length, 30);
  const s100 = simulateSequence(100);
  assert.equal(s100.state.order.length, 30);
  assert.equal(s100.state.order[0], 'c71');
});

test('failure path: without registerAdd nothing is evicted (spec §9.3)', () => {
  const state = createCapacityState();
  for (let i = 1; i <= 30; i++) registerAdd(state, `c${i}`);
  // A drawing fails → no registerAdd call → world untouched:
  assert.deepEqual(state.order.map((x) => Number(x.slice(1))), Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(remainingCapacity(state), 0);
});

test('replacement follows successful addition order, not name or time (spec §9.3)', () => {
  const state = createCapacityState();
  registerAdd(state, 'zara');
  for (let i = 0; i < 29; i++) registerAdd(state, `kid-${i}`);
  assert.equal(state.order.length, 30);
  const { removedId } = registerAdd(state, 'new-kid'); // 31st success
  assert.equal(removedId, 'zara'); // oldest by addition order
  assert.equal(state.order.length, 30);
});

test('snapshot + removal bookkeeping', () => {
  const state = createCapacityState();
  for (let i = 1; i <= 5; i++) registerAdd(state, `c${i}`);
  const snap = capacitySnapshot(state);
  assert.deepEqual(snap, { count: 5, max: 30, remaining: 25, oldest: 'c1' });
  registerRemove(state, 'c3');
  assert.equal(capacitySnapshot(state).count, 4);
  assert.equal(state.order.includes('c3'), false);
});
