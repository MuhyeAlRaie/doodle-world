/**
 * Doodle World v2.2 — placed worlds (slots), new movement profiles, the football game data.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolveCharacterType, pickSpawn, normalizeSlots, resolvePoints, resolvePois, MOVEMENT_PROFILES } from '../app/src/world/characterTypes.js';
import { kindOfProfile } from '../app/src/story/roles.js';

const world = (id) => JSON.parse(readFileSync(new URL(`../app/worlds/${id}/world.json`, import.meta.url), 'utf8'));
const NEW_WORLDS = ['supermarket', 'football-stadium', 'alphabet-express', 'counting-farm', 'safari-oasis', 'pirate-island', 'eid-square', 'ramadan-nights'];

test('every new world has its files and only known movement profiles', () => {
  const index = JSON.parse(readFileSync(new URL('../app/worlds/index.json', import.meta.url), 'utf8')).worlds;
  for (const id of NEW_WORLDS) {
    assert.ok(index.includes(id), `${id} in worlds/index.json`);
    for (const f of ['world.json', 'scene.html', 'guide.json', 'preview.webp']) assert.ok(existsSync(new URL(`../app/worlds/${id}/${f}`, import.meta.url)), `${id}/${f}`);
    const w = world(id);
    assert.ok(w.characterTypes.length >= 4, `${id}: several character types`);
    for (const t of w.characterTypes) {
      assert.ok(MOVEMENT_PROFILES.includes(t.movement.profile), `${id}/${t.id}: ${t.movement.profile}`);
      const r = resolveCharacterType(w, t.id);
      assert.equal(r.movement.profile, t.movement.profile, `${id}/${t.id} keeps its profile (slots/path/pois resolve)`);
      assert.ok(t.name.ar && t.name.en && t.hint.ar && t.hint.en, `${id}/${t.id} has bilingual name + hint`);
    }
  }
});

test('shop: each product type goes to its own shelf', () => {
  const w = world('supermarket');
  const bread = resolveCharacterType(w, 'bread');
  const milk = resolveCharacterType(w, 'drink');
  assert.equal(bread.spawn, 'slot');
  assert.equal(bread.slots.length, 8);
  const [bx] = pickSpawn(w, bread, 0);
  const [mx] = pickSpawn(w, milk, 0);
  assert.ok(bx < -5 && mx > 5, 'bakery on the left, fridge on the right');
  assert.equal(resolveCharacterType(w, 'shopper').path.length > 3, true);
});

test('slots: positions, anchors and junk', () => {
  const s = normalizeSlots([[1, 2, 3], { anchor: 'wagon-1', offset: [0, 1, 0], scale: 2 }, { pos: [1, 'x', 3] }, null, 'bad'], 0.5);
  assert.equal(s.length, 2);
  assert.deepEqual(s[0].pos, [1, 2, 3]);
  assert.equal(s[1].anchor, 'wagon-1');
  assert.equal(s[1].scale, 1);
  assert.deepEqual(resolvePoints('loop', { loop: [[0, 0], [1, 2, 3], ['a', 1]] }), [{ x: 0, z: 0 }, { x: 1, z: 3 }]);
  assert.equal(resolvePois([{ x: 1, z: 2, do: 'rm -rf' }])[0].do, 'look');
  // a seat type without slots falls back to swaying in place
  assert.equal(resolveCharacterType({ characterTypes: [{ id: 'a', movement: { profile: 'seat' } }] }, 'a').movement.profile, 'sway');
});

test('farm pens hold 1 + 2 + 3 + 4 animals, filled pen by pen', () => {
  const w = world('counting-farm');
  const a = resolveCharacterType(w, 'animal');
  assert.equal(a.slots.length, 10);
  const xs = a.slots.map((s) => s.pos[0]);
  assert.ok(xs[0] < xs[1] && xs[2] < xs[3], 'pen 1 first, then pen 2 …');
});

test('football: teams, goals and players', () => {
  const w = world('football-stadium');
  assert.equal(w.game.type, 'football');
  assert.ok(w.game.goals.a.x < w.game.goals.b.x);
  assert.equal(resolveCharacterType(w, 'player-red').team, 'a');
  assert.equal(resolveCharacterType(w, 'player-blue').team, 'b');
  assert.equal(resolveCharacterType(w, 'keeper').team, null);
});

test('story kinds for the new profiles', () => {
  assert.equal(kindOfProfile('seat'), 'still');
  assert.equal(kindOfProfile('cheer'), 'still');
  assert.equal(kindOfProfile('player'), 'ground');
  assert.equal(kindOfProfile('dance'), 'ground');
});
