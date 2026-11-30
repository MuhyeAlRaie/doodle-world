/**
 * Doodle World — background removal tests (spec §7.2).
 * Core promise: drawing strokes survive, paper background dies, enclosed
 * white regions survive, faint specks are cleaned.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removeBackground, removeBackgroundFromCanvas, rgbToLab } from '../app/src/imaging/backgroundRemoval.js';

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

/* ---------- LAB flood-fill (smart, lighting-tolerant) ---------- */

test('rgbToLab matches reference CIELAB values', () => {
  const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
  const white = rgbToLab(255, 255, 255);
  near(white[0], 100, 0.1); near(white[1], 0, 0.1); near(white[2], 0, 0.1);
  const black = rgbToLab(0, 0, 0);
  near(black[0], 0, 0.1);
  const red = rgbToLab(255, 0, 0);
  near(red[0], 53.24, 0.3); near(red[1], 80.09, 0.5); near(red[2], 67.20, 0.5);
});

// Paper that darkens strongly from left to right (window light / shadow).
const shadedPaper = (x, w) => {
  const v = Math.round(255 - (x / (w - 1)) * 145); // 255 → 110
  return [v, v - 2, v - 6];
};

test('uneven lighting: shaded paper is fully removed, centre stroke survives', () => {
  const W = 120, H = 90;
  const img = makeImage(W, H, (x, y) => {
    if (Math.abs(x - 60) < 4 && y > 15 && y < 75) return [40, 80, 220];
    return shadedPaper(x, W);
  });
  const out = removeBackground(img);
  let paperLeak = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (Math.abs(x - 60) < 6 && y > 12 && y < 78) continue;
    if (out.data[(y * W + x) * 4 + 3] > 0) paperLeak++;
  }
  assert.equal(paperLeak, 0, `${paperLeak} shaded-paper pixels leaked`);
  assert.ok(out.data[(45 * W + 60) * 4 + 3] > 200, 'stroke must stay opaque');
  assert.ok(out.metrics.shadingRange > 15, `shadingRange=${out.metrics.shadingRange}`);
});

test('soft cast shadow across the paper is not mistaken for drawing', () => {
  const W = 140, H = 100;
  const img = makeImage(W, H, (x, y) => {
    if ((x - 70) ** 2 + (y - 50) ** 2 < 400) return [220, 60, 60];     // red blob
    // Smooth diagonal shadow band (lightness dip, no hue change).
    const d = Math.abs((x + y) - 120) / 40;
    const dip = d < 1 ? Math.round(60 * (1 - d)) : 0;
    return [246 - dip, 244 - dip, 240 - dip];
  });
  const out = removeBackground(img);
  assert.ok(out.metrics.foregroundRatio > 0.05 && out.metrics.foregroundRatio < 0.12,
    `fg=${out.metrics.foregroundRatio}`);
  assert.equal(out.data[(10 * W + 10) * 4 + 3], 0);
  assert.equal(out.data[(90 * W + 30) * 4 + 3], 0); // darkest part of the shadow band (x+y=120), outside the blob
  assert.ok(out.data[(50 * W + 70) * 4 + 3] > 200);
});

test('pale yellow crayon (low lightness contrast, strong chroma) survives', () => {
  const img = makeImage(120, 90, (x, y) => {
    if ((x - 60) ** 2 + (y - 45) ** 2 < 600) return [255, 240, 150];
    return PAPER;
  });
  const out = removeBackground(img);
  assert.ok(out.data[(45 * 120 + 60) * 4 + 3] > 200, 'yellow fill should be opaque');
  assert.equal(out.data[(5 * 120 + 5) * 4 + 3], 0);
});

// Outline with a 2px gap in the top wall; interior right half is paper-coloured.
const gappedRing = (x, y) => {
  const gap = (x === 75 || x === 76) && y < 30;
  const onRing =
    (Math.abs(x - 40) < 4 || Math.abs(x - 90) < 4) && y > 20 && y < 70 ||
    (Math.abs(y - 20) < 4 || Math.abs(y - 70) < 4) && x > 20 && x < 110;
  if (onRing && !gap) return [60, 60, 66];
  return PAPER;
};

test("enclosedPaper:'keep' preserves paper inside an outline with a tiny gap (no leak)", () => {
  const img = makeImage(130, 90, gappedRing);
  const out = removeBackground(img, { enclosedPaper: 'keep' });
  assert.equal(out.data[(45 * 130 + 78) * 4 + 3], 255, 'interior must stay opaque');
  assert.equal(out.data[(5 * 130 + 5) * 4 + 3], 0, 'outside paper must be gone');
});

test('gapClose:0 lets the fill leak through the gap (control)', () => {
  const img = makeImage(130, 90, gappedRing);
  const out = removeBackground(img, { enclosedPaper: 'keep', gapClose: 0 });
  assert.equal(out.data[(45 * 130 + 78) * 4 + 3], 0, 'without gap closing the interior is eaten');
});

test("'keep' mode leaves no paper halo around the OUTSIDE of the outline", () => {
  const img = makeImage(130, 90, (x, y) => gappedRing(x, y));
  const out = removeBackground(img, { enclosedPaper: 'keep' });
  // Pixel just outside the left wall (wall spans x 37..43).
  assert.equal(out.data[(45 * 130 + 35) * 4 + 3], 0);
  assert.equal(out.data[(45 * 130 + 34) * 4 + 3], 0);
});

test('removeBackgroundFromCanvas reads, processes and writes back via 2D context', () => {
  const W = 60, H = 40;
  const img = makeImage(W, H, (x, y) => ((x - 30) ** 2 + (y - 20) ** 2 < 120 ? [30, 140, 60] : PAPER));
  let written = null;
  const canvas = {
    width: W, height: H,
    getContext: () => ({
      getImageData: () => ({ data: img.data, width: W, height: H }),
      putImageData: (d) => { written = d; },
    }),
  };
  globalThis.ImageData = class { constructor(data, width, height) { this.data = data; this.width = width; this.height = height; } };
  try {
    const metrics = removeBackgroundFromCanvas(canvas);
    assert.ok(written, 'putImageData must be called');
    assert.equal(written.data[(20 * W + 30) * 4 + 3], 255);
    assert.equal(written.data[3], 0);
    assert.ok(metrics.foregroundRatio > 0.05);
  } finally {
    delete globalThis.ImageData;
  }
});

test('performance: 1400×1000 paper processes in a sane time', () => {
  const W = 1400, H = 1000;
  const img = makeImage(W, H, (x, y) => ((x - 700) ** 2 + (y - 500) ** 2 < 90000 ? [200, 70, 60] : shadedPaper(x, W)));
  const t0 = performance.now();
  const out = removeBackground(img);
  const ms = performance.now() - t0;
  assert.ok(out.metrics.foregroundRatio > 0.15);
  assert.ok(ms < 4000, `took ${ms.toFixed(0)}ms`);
});
