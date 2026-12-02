/**
 * Doodle World — character type resolution + placement tests.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveCharacterType, pickSpawn, listCharacterTypes, isValidTypeId } from '../app/src/world/characterTypes.js';

const world = (id) => JSON.parse(readFileSync(new URL(`../app/worlds/${id}/world.json`, import.meta.url), 'utf8'));

test('flyers live in the sky, walkers on the ground, plants in the back', () => {
  const g = world('magical-garden');
  const fly = resolveCharacterType(g, 'flyer');
  const walk = resolveCharacterType(g, 'walker');
  const plant = resolveCharacterType(g, 'plant');
  assert.equal(fly.movement.profile, 'fly');
  assert.ok(fly.yRange[0] > g.boundaries.min[1] + 1, 'flyers spawn high');
  assert.equal(fly.anchor, 'center');
  assert.deepEqual(walk.yRange, [0, 0]);
  assert.equal(walk.anchor, 'feet');
  assert.equal(plant.movement.profile, 'sway');
  for (let i = 0; i < 50; i++) {
    const [, y, z] = pickSpawn(g, plant, i);
    assert.equal(y, 0);
    assert.ok(z <= -2.2 && z >= -5.5, `plant z ${z}`);
    const [, fy] = pickSpawn(g, fly, i);
    assert.ok(fy >= fly.yRange[0] && fy <= fly.yRange[1]);
  }
});

test('unknown / hostile type ids fall back to the world default', () => {
  const u = world('underwater-adventure');
  assert.equal(resolveCharacterType(u, 'nope').id, 'fish');
  assert.equal(resolveCharacterType(u, undefined).id, 'fish');
  assert.equal(resolveCharacterType(u, '__proto__').id, 'fish');
  assert.ok(!isValidTypeId('Bad Id'));
});

test('a world without characterTypes still works (custom GLB worlds)', () => {
  const g = world('outer-space');
  delete g.characterTypes; delete g.defaultCharacterType;
  const types = listCharacterTypes(g);
  assert.equal(types.length, 1);
  const r = resolveCharacterType(g, 'whatever');
  assert.equal(r.movement.profile, 'float');
  assert.deepEqual(r.yRange, [g.boundaries.min[1], g.boundaries.max[1]]);
});

test('walkers use the front-friendly spawn points', () => {
  const f = world('enchanted-forest');
  const w = resolveCharacterType(f, 'walker');
  assert.equal(w.spawn, 'points');
  const p = pickSpawn(f, w, 3);
  assert.deepEqual(p, [f.spawnPoints[3][0], 0, f.spawnPoints[3][2]]);
});
