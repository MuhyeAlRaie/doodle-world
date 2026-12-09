/**
 * Doodle World — world guides, categories and printable coloring pages.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { validateGuide, validateStoryGuide, matchesFilter, countByCategory, wrapText, escapeXml } from '../app/src/guides/guideFormat.js';
import { artIds, artSvg, artThumb } from '../app/src/guides/art.js';

const appRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'app');
const json = (p) => JSON.parse(readFileSync(join(appRoot, p), 'utf8'));
const categories = json('worlds/categories.json');
const enabled = json('config/experience.config.json').enabledWorlds;

test('categories.json: unique ids, bilingual names, the requested categories exist', () => {
  const ids = categories.categories.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['letters-words', 'numbers-math', 'nature-animals', 'fantasy-adventure', 'sports-play', 'holidays', 'occasions']) assert.ok(ids.includes(id), id);
  const occasions = categories.categories.flatMap((c) => (c.occasions || []).map((o) => o.id));
  for (const id of ['ramadan', 'eid-al-fitr', 'eid-al-adha', 'christmas', 'birthday']) assert.ok(occasions.includes(id), id);
  for (const c of categories.categories) { assert.ok(c.name.ar && c.name.en); assert.ok(c.description.ar && c.description.en); }
});

test('every enabled world has a valid guide.json (categories, ages, art, character types)', () => {
  for (const id of enabled) {
    const path = `worlds/${id}/guide.json`;
    assert.ok(existsSync(join(appRoot, path)), `${path} missing`);
    const guide = json(path);
    const manifest = json(`worlds/${id}/world.json`);
    const typeIds = (manifest.characterTypes || []).map((c) => c.id);
    const { errors } = validateGuide(guide, { categories, artIds: artIds(), typeIds });
    assert.deepEqual(errors, [], `${id}: ${errors.join('; ')}`);
    assert.ok(guide.suggestedCharacters.length >= 3, `${id}: at least 3 suggested characters`);
    assert.ok(guide.activities.length >= 3, `${id}: at least 3 activities`);
  }
});

test('story guides are valid', () => {
  for (const id of json('stories/index.json').stories) {
    const p = `stories/${id}/guide.json`;
    if (!existsSync(join(appRoot, p))) continue;
    const { errors } = validateStoryGuide(json(p));
    assert.deepEqual(errors, [], `${id}: ${errors.join('; ')}`);
  }
});

test('validateGuide catches the common mistakes', () => {
  const { errors } = validateGuide({ categories: ['nope'], ages: { min: 9, max: 3 }, suggestedCharacters: [{ art: 'dragon', name: { ar: 'x', en: 'x' } }] }, { categories, artIds: artIds() });
  assert.ok(errors.some((e) => e.includes('unknown id "nope"')));
  assert.ok(errors.some((e) => e.startsWith('ages')));
  assert.ok(errors.some((e) => e.includes('"dragon"')));
  assert.ok(errors.some((e) => e.startsWith('about')));
});

test('filters: category, occasion and age', () => {
  const g = { categories: ['holidays'], occasions: ['christmas'], ages: { min: 3, max: 8 } };
  assert.ok(matchesFilter(g, {}));
  assert.ok(matchesFilter(g, { category: 'holidays' }));
  assert.ok(matchesFilter(g, { category: 'holidays', occasion: 'christmas' }));
  assert.ok(!matchesFilter(g, { category: 'holidays', occasion: 'ramadan' }));
  assert.ok(!matchesFilter(g, { category: 'sports-play' }));
  assert.ok(matchesFilter(g, { age: 8 }));
  assert.ok(!matchesFilter(g, { age: 9 }));
  assert.ok(matchesFilter(null, {}));
  assert.ok(!matchesFilter(null, { category: 'holidays' }));
  assert.deepEqual(countByCategory([g, null, { categories: ['holidays', 'occasions'] }]), { holidays: 2, occasions: 1, 'occasion:christmas': 1 });
});

test('line art: every drawing is a non-empty SVG fragment', () => {
  assert.ok(artIds().length >= 30);
  for (const id of artIds()) {
    const s = artSvg(id);
    assert.ok(s.startsWith('<g') && s.endsWith('</g>') && !s.includes('NaN') && !s.includes('undefined'), id);
    assert.ok(artThumb(id).startsWith('<svg'), id);
  }
  assert.equal(artSvg('unknown'), null);
});

test('text helpers', () => {
  assert.deepEqual(wrapText('one two three four', 9), ['one two', 'three', 'four']);
  assert.equal(escapeXml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
});
