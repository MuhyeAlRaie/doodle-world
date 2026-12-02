/**
 * Doodle World — paper detection tests (spec §6.2).
 * Synthetic frames: bright paper on dark background, rotated paper,
 * too-small paper, noise. Pure pixel buffers, no DOM.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectPaper, toGray, otsuThreshold, frameDiff, laplacianVariance } from '../app/src/imaging/paperDetector.js';

function frame(w, h, paint) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const [r, g, b] = paint(x, y);
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

const DARK_BG = (x, y) => [35, 38, 48];
const PAPER = (x, y) => [242, 240, 235];

test('bright paper covering ~16% of frame is detected (spec §6.2)', () => {
  const img = frame(240, 180, (x, y) => (x >= 60 && x < 156 && y >= 40 && y < 112 ? PAPER(x, y) : DARK_BG(x, y)));
  const expected = ((156 - 60) * (112 - 40)) / (240 * 180);
  const d = detectPaper(img);
  assert.equal(d.present, true);
  assert.ok(Math.abs(d.areaRatio - expected) < 0.02, `areaRatio ${d.areaRatio} vs ${expected}`);
  assert.ok(d.corners.tl && d.corners.tr && d.corners.br && d.corners.bl);
  assert.ok(d.bbox.w > 80 && d.bbox.h > 60);
});

test('no paper → present=false with PAPER_NOT_DETECTED', () => {
  const img = frame(240, 180, DARK_BG);
  const d = detectPaper(img);
  assert.equal(d.present, false);
  assert.equal(d.reason, 'PAPER_NOT_DETECTED');
});

test('tiny paper below minPaperAreaRatio is rejected', () => {
  const img = frame(240, 180, (x, y) => (x >= 100 && x < 130 && y >= 80 && y < 100 ? PAPER(x, y) : DARK_BG(x, y)));
  const d = detectPaper(img);
  assert.equal(d.present, false);
});

test('rotated paper still detected with bbox covering it', () => {
  // Diagonal paper: bright where within rotated rect approximation
  const img = frame(240, 180, (x, y) => {
    const u = (x - 120) * Math.cos(0.4) + (y - 90) * Math.sin(0.4);
    const v = -(x - 120) * Math.sin(0.4) + (y - 90) * Math.cos(0.4);
    return Math.abs(u) < 45 && Math.abs(v) < 32 ? PAPER(x, y) : DARK_BG(x, y);
  });
  const d = detectPaper(img);
  assert.equal(d.present, true);
  assert.ok(Math.abs(d.rotationDeg) > 5, `expected rotation, got ${d.rotationDeg}`);
});

test('drawing strokes on paper do not prevent detection (largest region wins)', () => {
  const img = frame(240, 180, (x, y) => {
    const onPaper = x >= 50 && x < 170 && y >= 40 && y < 130;
    if (!onPaper) return DARK_BG(x, y);
    // A red house + sun drawn on the paper
    const inHouse = x > 70 && x < 110 && y > 80 && y < 115;
    const inSun = (x - 140) ** 2 + (y - 70) ** 2 < 200;
    if (inHouse) return [200, 60, 60];
    if (inSun) return [240, 190, 60];
    return PAPER(x, y);
  });
  const d = detectPaper(img);
  assert.equal(d.present, true);
  assert.ok(d.areaRatio > 0.15);
});

test('low brightness flags POOR_LIGHTING (spec §6.5)', () => {
  const img = frame(240, 180, () => [12, 12, 14]);
  const d = detectPaper(img);
  assert.ok(d.problems.includes('POOR_LIGHTING'));
});

test('flat image flags BLURRY_IMAGE (low laplacian variance)', () => {
  const img = frame(240, 180, () => [128, 128, 128]);
  const d = detectPaper(img);
  assert.ok(d.problems.includes('BLURRY_IMAGE'));
  assert.ok(d.blurVariance < 15);
});

test('otsu + strict mask separate a bimodal frame', () => {
  const gray = new Float32Array(1000);
  gray.fill(30, 0, 500);
  gray.fill(220, 500);
  const t = otsuThreshold(gray);
  assert.ok(t >= 30 && t <= 220, `threshold ${t}`);
  // Masking with strict '>' must separate the two modes exactly.
  let above = 0;
  for (let i = 0; i < gray.length; i++) if (gray[i] > t) above++;
  assert.equal(above, 500);
  const g1 = toGray(frame(4, 4, (x, y) => [x < 2 ? 0 : 255, 0, 0]));
  assert.equal(frameDiff(g1, g1), 0);
});

test('laplacian variance high on textured frame, low on flat', () => {
  const flat = toGray(frame(60, 60, () => [100, 100, 100]));
  const noisy = toGray(frame(60, 60, (x, y) => {
    const v = (x + y) % 2 ? 255 : 0;
    return [v, v, v];
  }));
  assert.ok(laplacianVariance(flat, 60, 60) < 1);
  assert.ok(laplacianVariance(noisy, 60, 60) > 1000);
});
