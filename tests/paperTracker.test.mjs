import test from 'node:test';
import assert from 'node:assert/strict';
import { PaperTracker, OneEuroFilter } from '../app/src/camera/paperTracker.js';

let seed = 5;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
const BASE = { tl: { x: 40, y: 30 }, tr: { x: 200, y: 34 }, br: { x: 196, y: 150 }, bl: { x: 36, y: 146 } };
const KEYS = ['tl', 'tr', 'br', 'bl'];
const shift = (q, dx, dy) => Object.fromEntries(KEYS.map((k) => [k, { x: q[k].x + dx, y: q[k].y + dy }]));
const jitter = (q, amp) => Object.fromEntries(KEYS.map((k) => [k, { x: q[k].x + rnd() * 2 * amp, y: q[k].y + rnd() * 2 * amp }]));
const det = (corners) => ({ present: true, corners, areaRatio: 0.4 });
const none = () => ({ present: false, reason: 'PAPER_NOT_DETECTED' });
const err = (a, b) => Math.max(...KEYS.map((k) => Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y)));
const std = (xs) => { const m = xs.reduce((s, v) => s + v, 0) / xs.length; return Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / xs.length); };

test('OneEuroFilter: still signal is smoothed, fast signal is followed', () => {
  const f = new OneEuroFilter({ minCutoff: 0.8, beta: 0.06, dCutoff: 1 });
  const out = [];
  for (let i = 0; i < 40; i++) out.push(f.filter(100 + rnd() * 4, 0.09));
  assert.ok(std(out.slice(10)) < std(Array.from({ length: 30 }, () => rnd() * 4)) * 0.6);
  const g = new OneEuroFilter({ minCutoff: 0.8, beta: 0.06, dCutoff: 1 });
  let last = 0;
  for (let i = 0; i < 20; i++) last = g.filter(i * 20, 0.09); // 220 px/s
  assert.ok(Math.abs(last - 19 * 20) < 25, `lag ${Math.abs(last - 380)}`);
});

test('static paper: jitter is cut by more than half', () => {
  const t = new PaperTracker();
  const rawX = [], smX = [];
  for (let i = 0; i < 80; i++) {
    const raw = jitter(BASE, 1.5);
    const r = t.update(det(raw), i * 90);
    if (i >= 20) { rawX.push(raw.tl.x); smX.push(r.corners.tl.x); }
  }
  assert.ok(std(smX) < std(rawX) * 0.5, `raw ${std(rawX).toFixed(2)} → ${std(smX).toFixed(2)}`);
});

test('moving paper: the smoothed quad follows with small lag', () => {
  const t = new PaperTracker();
  let r;
  for (let i = 0; i < 30; i++) r = t.update(det(shift(BASE, i * 4, i * 2)), i * 90);
  const truth = shift(BASE, 29 * 4, 29 * 2);
  assert.ok(err(r.corners, truth) < 14, `lag ${err(r.corners, truth).toFixed(1)} px`);
  assert.equal(r.present, true);
});

test('flicker: 1–3 lost frames keep the paper present (coasting), 4 lose it', () => {
  const t = new PaperTracker();
  for (let i = 0; i < 12; i++) t.update(det(BASE), i * 90);
  const r1 = t.update(none(), 12 * 90);
  const r2 = t.update(none(), 13 * 90);
  const r3 = t.update(none(), 14 * 90);
  assert.ok(r1.present && r1.coasting && r2.present && r3.present);
  assert.ok(err(r3.corners, BASE) < 1.5);
  const r4 = t.update(none(), 15 * 90);
  assert.equal(r4.present, false);
  assert.equal(r4.corners, null);
});

test('coasting ends as soon as the paper is seen again', () => {
  const t = new PaperTracker();
  for (let i = 0; i < 10; i++) t.update(det(BASE), i * 90);
  t.update(none(), 10 * 90);
  const r = t.update(det(BASE), 11 * 90);
  assert.equal(r.present, true);
  assert.equal(r.coasting, false);
});

test('a one-frame outlier is ignored; a persistent jump re-acquires', () => {
  const t = new PaperTracker();
  for (let i = 0; i < 15; i++) t.update(det(BASE), i * 90);
  const far = shift(BASE, 120, 60);
  const o = t.update(det(far), 15 * 90);
  assert.ok(o.coasting, 'outlier frame should not move the quad');
  assert.ok(err(o.corners, BASE) < 3);
  const back = t.update(det(BASE), 16 * 90);
  assert.ok(err(back.corners, BASE) < 3);
  // Now the paper really moved: 3 consecutive frames at the new place.
  let last;
  for (let i = 0; i < 3; i++) last = t.update(det(far), (17 + i) * 90);
  assert.equal(last.jumped, true);
  assert.ok(err(last.corners, far) < 1.5);
});

test('reset forgets everything', () => {
  const t = new PaperTracker();
  for (let i = 0; i < 5; i++) t.update(det(BASE), i * 90);
  t.reset();
  const r = t.update(none(), 999);
  assert.equal(r.present, false);
});

test('a never-seen paper is simply "not present"', () => {
  const t = new PaperTracker();
  const r = t.update(none(), 0);
  assert.equal(r.present, false);
  assert.equal(r.confidence, 0);
});
