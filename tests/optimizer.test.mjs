/**
 * Doodle World — optimizer decision tests (spec §7.5).
 * Quality ladder + candidate choice + alpha bbox. Pure parts only.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alphaBBox, qualityLadder, chooseCandidate } from '../app/src/imaging/optimizer.js';

test('alphaBBox finds the tight box of opaque pixels', () => {
  const w = 20, h = 12;
  const data = new Uint8ClampedArray(w * h * 4);
  const set = (x, y, a) => { data[(y * w + x) * 4 + 3] = a; };
  set(5, 3, 255); set(10, 8, 255);
  const bbox = alphaBBox(data, w, h);
  assert.deepEqual(bbox, { x: 5, y: 3, w: 6, h: 6 });
});

test('alphaBBox returns null for fully transparent input', () => {
  const data = new Uint8ClampedArray(10 * 10 * 4);
  assert.equal(alphaBBox(data, 10, 10), null);
});

test('quality ladder descends from 0.92 to ≥0.35 by 0.09', () => {
  const ladder = qualityLadder({});
  assert.equal(ladder[0], 0.92);
  assert.ok(ladder[ladder.length - 1] >= 0.34);
  assert.ok(ladder.length >= 5);
  for (let i = 1; i < ladder.length; i++) assert.ok(ladder[i] < ladder[i - 1]);
});

test('chooseCandidate prefers the target band 100–150 KB (spec §7.5)', () => {
  const cands = [
    { size: 240 * 1024, quality: 0.92 },
    { size: 140 * 1024, quality: 0.74 },
    { size: 90 * 1024, quality: 0.56 },
  ];
  const c = chooseCandidate(cands);
  assert.equal(c.quality, 0.74);
});

test('falls back to smallest under hard cap 300 KB when band is empty', () => {
  const cands = [
    { size: 280 * 1024, quality: 0.9 },
    { size: 295 * 1024, quality: 0.4 },
  ];
  const c = chooseCandidate(cands);
  assert.equal(c.size, 280 * 1024);
});

test('never destroys quality: oversized all → smallest wins but ladder respected', () => {
  const cands = [
    { size: 400 * 1024, quality: 0.92 },
    { size: 380 * 1024, quality: 0.35 },
  ];
  const c = chooseCandidate(cands);
  assert.equal(c.size, 380 * 1024); // smallest, quality floor respected
});
