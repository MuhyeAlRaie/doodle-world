import test from 'node:test';
import assert from 'node:assert/strict';
import { assignStoryRoles, summarizeStoryCast } from '../app/src/world/storyDirector.js';

test('every drawing receives exactly one story role for 1–30 drawings', () => {
  for (let count = 1; count <= 30; count++) {
    const records = Array.from({ length: count }, (_, i) => ({ id: `c${i}`, bornAt: i }));
    const cast = assignStoryRoles(records);
    assert.equal(cast.length, count);
    assert.equal(new Set(cast.map(x => x.id)).size, count);
    assert.equal(cast.filter(x => x.role === 'hero').length, 1);
    assert.ok(cast.every(x => ['hero', 'guide', 'helper', 'explorer', 'friend'].includes(x.role)));
    const counts = summarizeStoryCast(cast);
    assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), count);
  }
});

test('cast assignment is stable and preserves arrival order', () => {
  const records = [{ id: 'later', bornAt: 20 }, { id: 'first', bornAt: 1 }];
  const cast = assignStoryRoles(records);
  assert.deepEqual(cast.map(x => x.id), ['first', 'later']);
  assert.equal(cast[0].role, 'hero');
  assert.equal(cast[1].role, 'guide');
});

test('empty cast is supported before any drawing is received', () => {
  assert.deepEqual(assignStoryRoles([]), []);
  assert.deepEqual(summarizeStoryCast([]), { hero: 0, guide: 0, helper: 0, explorer: 0, friend: 0 });
});
