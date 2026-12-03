/**
 * Doodle World v1.2 — procedural "recipe" worlds.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeRecipe, rng, KIND_NAMES } from '../app/src/worlds/recipe.js';
import { validateManifest } from '../app/src/world/worldLoader.js';

const appRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'app');

test('recipe: defaults fill in, unknown kinds and animations are rejected', () => {
  const r = normalizeRecipe({ scatter: [{ kind: 'tree' }] });
  assert.equal(r.scatter[0].count, 6);
  assert.deepEqual(r.scatter[0].ring, [9, 14]);
  assert.throws(() => normalizeRecipe({ scatter: [{ kind: 'dragon' }] }), /kind "dragon"/);
  assert.throws(() => normalizeRecipe({ scatter: [{ kind: 'tree', animate: 'explode' }] }), /animate/);
  assert.ok(KIND_NAMES.length >= 12);
});

test('recipe: same seed → same layout', () => {
  const a = rng(42); const b = rng(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('every world in worlds/index.json has a valid manifest; recipe worlds have valid recipes', () => {
  const ids = JSON.parse(readFileSync(join(appRoot, 'worlds/index.json'), 'utf8')).worlds;
  for (const id of ids) {
    const m = JSON.parse(readFileSync(join(appRoot, `worlds/${id}/world.json`), 'utf8'));
    assert.ok(validateManifest(m, id));
    assert.ok(m.name.ar && m.name.en, `${id}: bilingual name`);
    assert.ok(Array.isArray(m.characterTypes) && m.characterTypes.length, `${id}: characterTypes`);
    if (m.environment?.builder === 'recipe') assert.ok(normalizeRecipe(m.environment.recipe));
  }
});
