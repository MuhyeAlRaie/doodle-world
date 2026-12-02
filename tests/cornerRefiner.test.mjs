import test from 'node:test';
import assert from 'node:assert/strict';
import { refineQuad, scaleQuad } from '../app/src/imaging/cornerRefiner.js';

let seed = 99;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };

const W = 800, H = 600;
const TRUE = { tl: { x: 140, y: 90 }, tr: { x: 690, y: 120 }, br: { x: 660, y: 520 }, bl: { x: 110, y: 480 } };
const ORDER = ['tl', 'tr', 'br', 'bl'];

const inside = (q, x, y) => {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[ORDER[i]], b = q[ORDER[(i + 1) % 4]];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    const s = Math.sign(c);
    if (s === 0) continue;
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
};

/** Render a paper quad (anti-aliased) on a darker background with noise and optional occluders. */
function render(q, { bg = 55, paper = 235, noise = 4, occluders = [] } = {}) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let cov = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) if (inside(q, x + (sx + 0.5) / 3, y + (sy + 0.5) / 3)) cov++;
    cov /= 9;
    let r = bg + (paper - bg) * cov, g = r, b = r - 4 * cov;
    for (const o of occluders) if (o(x, y)) { r = 205; g = 150; b = 120; }
    const i = (y * W + x) * 4;
    data[i] = r + rnd() * noise * 2; data[i + 1] = g + rnd() * noise * 2; data[i + 2] = b + rnd() * noise * 2; data[i + 3] = 255;
  }
  return { data, width: W, height: H };
}
const perturb = (q, amp) => Object.fromEntries(ORDER.map((k) => [k, { x: q[k].x + (k === 'tl' || k === 'bl' ? -1 : 1) * amp, y: q[k].y + (k === 'tl' || k === 'tr' ? -1 : 1) * amp * 0.7 }]));
const maxErr = (a, b) => Math.max(...ORDER.map((k) => Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y)));

test('refineQuad pulls corners that were 5 px off to sub-pixel accuracy', () => {
  const img = render(TRUE);
  const rough = perturb(TRUE, 5);
  const before = maxErr(rough, TRUE);
  const res = refineQuad(img, rough);
  assert.ok(res.ok, res.reason);
  const after = maxErr(res.corners, TRUE);
  assert.ok(before > 5, `rough error ${before}`);
  assert.ok(after < 1.0, `refined error ${after.toFixed(2)} px (was ${before.toFixed(1)})`);
});

test('a finger covering part of an edge is rejected as an outlier', () => {
  const finger = (x, y) => x > 330 && x < 450 && y > 96 && y < 140; // overlaps the top edge
  const img = render(TRUE, { occluders: [finger] });
  const res = refineQuad(img, perturb(TRUE, 4));
  assert.ok(res.ok, res.reason);
  assert.ok(maxErr(res.corners, TRUE) < 2.0, `err ${maxErr(res.corners, TRUE).toFixed(2)}`);
});

test('works at phone scale: corners found from a low-res estimate (scaleQuad ×4)', () => {
  const img = render(TRUE);
  // Pretend detection ran at 1/4 resolution and was off by 1 px there → 4 px at full-res.
  const low = scaleQuad(TRUE, 0.25);
  const noisyLow = perturb(low, 1);
  const rough = scaleQuad(noisyLow, 4);
  const res = refineQuad(img, rough);
  assert.ok(res.ok, res.reason);
  assert.ok(maxErr(res.corners, TRUE) < 1.0);
});

test('no paper edge in the image → refuses (caller keeps the original corners)', () => {
  const data = new Uint8ClampedArray(W * H * 4).fill(128);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const res = refineQuad({ data, width: W, height: H }, TRUE);
  assert.equal(res.ok, false);
  assert.deepEqual(res.corners, TRUE);
});

test('implausible refinement (quad far from the real paper) is rejected, not trusted', () => {
  const img = render(TRUE);
  const wrong = scaleQuad(TRUE, 0.6); // a much smaller quad floating inside the paper
  const res = refineQuad(img, wrong);
  assert.equal(res.ok, false);
});

test('degenerate input is handled', () => {
  assert.equal(refineQuad({ data: new Uint8ClampedArray(16), width: 2, height: 2 }, null).ok, false);
  const flat = { tl: { x: 5, y: 5 }, tr: { x: 5, y: 5 }, br: { x: 5, y: 5 }, bl: { x: 5, y: 5 } };
  assert.equal(refineQuad({ data: new Uint8ClampedArray(16), width: 2, height: 2 }, flat).ok, false);
});
