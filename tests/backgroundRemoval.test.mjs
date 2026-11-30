/**
 * Doodle World — background removal tests (spec §7.2).
 * Core promise: drawing strokes survive, paper background dies, enclosed
 * white regions survive, faint specks are cleaned.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removeBackground } from '../app/src/imaging/backgroundRemoval.js';

function makeImage(w, h, painter) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const [r, g, b, a = 255] = painter(x, y);
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
  }
  return { data, width: w, height: h };
}

const PAPER = [246, 244, 240];

test('plain paper → almost fully transparent', () => {
  const img = makeImage(120, 90, () => PAPER);
  const out = removeBackground(img);
  assert.ok(out.metrics.foregroundRatio < 0.02, `fg=${out.metrics.foregroundRatio}`);
});

test('a drawn stroke survives background removal', () => {
  const img = makeImage(120, 90, (x, y) => {
    // Bold vertical blue stroke through the middle
    if (Math.abs(x - 60) < 4 && y > 15 && y < 75) return [40, 80, 220];
    return PAPER;
  });
  const out = removeBackground(img);
  // Check the stroke pixels are opaque
  const i = (45 * 120 + 60) * 4;
  assert.ok(out.data[i + 3] > 200, `alpha=${out.data[i + 3]}`);
  assert.ok(out.metrics.foregroundRatio > 0.01 && out.metrics.foregroundRatio < 0.2);
});

test('enclosed regions: colored fill survives, enclosed white gap stays transparent (spec §7.2)', () => {
  const img = makeImage(120, 90, (x, y) => {
    // Square outline in dark crayon; left half colored red, right half white.
    const onRing =
      (Math.abs(x - 40) < 4 || Math.abs(x - 90) < 4) && y > 20 && y < 70 ||
      (Math.abs(y - 20) < 4 || Math.abs(y - 70) < 4) && x > 20 && x < 110;
    if (onRing) return [60, 60, 66];
    const inside = x > 44 && x < 86 && y > 24 && y < 66;
    if (inside) return x < 65 ? [210, 80, 70] : PAPER;
    return PAPER;
  });
  const out = removeBackground(img);
  const colored = (45 * 120 + 52) * 4;
  assert.ok(out.data[colored + 3] > 180, `enclosed colored alpha=${out.data[colored + 3]}`);
  // Paper outside the ring is gone.
  const outside = (5 * 120 + 5) * 4;
  assert.equal(out.data[outside + 3], 0);
  // Enclosed white gap remains a transparent gap (documented behavior:
  // strokes are kept, paper-colored gaps are transparent — like a cutout).
  const gap = (45 * 120 + 78) * 4;
  assert.equal(out.data[gap + 3], 0);
});

test('coloring inside shapes survives (multi-color drawing)', () => {
  const img = makeImage(120, 90, (x, y) => {
    const inCircle = (x - 60) ** 2 + (y - 45) ** 2 < 900;
    if (inCircle) return (x < 60 ? [230, 90, 60] : [90, 160, 230]);
    return PAPER;
  });
  const out = removeBackground(img);
  assert.ok(out.metrics.foregroundRatio > 0.15, `fg=${out.metrics.foregroundRatio}`);
  const left = (45 * 120 + 50) * 4;
  const right = (45 * 120 + 70) * 4;
  assert.ok(out.data[left + 3] > 200);
  assert.ok(out.data[right + 3] > 200);
});

test('tiny noise specks are removed (despeckle)', () => {
  const img = makeImage(120, 90, (x, y) => {
    if (x === 30 && y === 30) return [200, 50, 50];   // 1px speck
    if (x === 100 && y === 70) return [50, 200, 50];  // another
    return PAPER;
  });
  const out = removeBackground(img);
  const s1 = (30 * 120 + 30) * 4;
  assert.equal(out.data[s1 + 3], 0, 'speck should be removed');
  assert.ok(out.metrics.specksRemoved > 0);
});

test('metrics report foreground ratio for the quality gate', () => {
  const img = makeImage(100, 100, () => PAPER);
  const out = removeBackground(img);
  assert.equal(typeof out.metrics.foregroundRatio, 'number');
  assert.ok(out.metrics.foregroundRatio >= 0);
  assert.equal(out.width, 100);
  assert.equal(out.height, 100);
});
