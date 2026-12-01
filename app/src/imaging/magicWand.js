/**
 * Doodle World — Magic Wand selection (manual editor, spec §7.3).
 *
 * Click a spot → select the pixels whose colour is close to it (CIELAB ΔE ≤
 * tolerance), either only the connected region (flood fill, default) or every
 * similar pixel in the image. A soft band above the tolerance gives smooth
 * edges. The result is a 0..255 weight per pixel that is applied to the alpha
 * channel as REMOVE (erase the selection), RESTORE (bring it back) or KEEP
 * (erase everything outside it).
 *
 * Colour is read from RGB, which every engine leaves untouched, so the wand
 * works on both the raw paper and an already cut-out result.
 */

import { toLabPlanes } from './backgroundRemoval.js';

export const WAND_DEFAULTS = {
  tolerance: 24,        // CIELAB ΔE (≈ 2 = imperceptible … 60 = very different)
  contiguous: true,     // true = flood fill from the click, false = whole image
  lightnessWeight: 0.8, // <1 forgives lighting differences a little
  softness: null,       // edge band above the tolerance; null → max(2, tolerance·0.25)
};

const planeCache = new WeakMap();

/** LAB planes cached per pixel buffer (alpha edits keep RGB, so the cache stays valid). */
export function getLabPlanes(buffer) {
  let p = planeCache.get(buffer.data);
  if (!p || p.n !== buffer.width * buffer.height) {
    p = { ...toLabPlanes(buffer.data, buffer.width * buffer.height), n: buffer.width * buffer.height };
    planeCache.set(buffer.data, p);
  }
  return p;
}

/**
 * @param {{data:Uint8ClampedArray,width:number,height:number}} buffer
 * @returns {{weights:Uint8Array, count:number, seed:{L:number,a:number,b:number}}|null}
 */
export function wandSelect(buffer, x, y, opts = {}) {
  const o = { ...WAND_DEFAULTS, ...opts };
  const { width, height } = buffer;
  const sx = Math.round(x), sy = Math.round(y);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const { L, A, B } = getLabPlanes(buffer);
  const wL = o.lightnessWeight;
  const tol = Math.max(0, o.tolerance);
  const soft = o.softness ?? Math.max(2, tol * 0.25);
  const limit = tol + soft;

  // Seed colour = mean of the 3×3 neighbourhood (robust against sensor noise).
  let sl = 0, sa = 0, sb = 0, k = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const px = sx + dx, py = sy + dy;
    if (px < 0 || py < 0 || px >= width || py >= height) continue;
    const i = py * width + px;
    sl += L[i]; sa += A[i]; sb += B[i]; k++;
  }
  const seed = { L: sl / k, a: sa / k, b: sb / k };

  const dist = (i) => {
    const dl = (L[i] - seed.L) * wL, da = A[i] - seed.a, db = B[i] - seed.b;
    return Math.sqrt(dl * dl + da * da + db * db);
  };
  const weightOf = (d) => (d <= tol ? 255 : Math.round(255 * (1 - (d - tol) / soft)));

  const n = width * height;
  const weights = new Uint8Array(n);
  let count = 0;

  if (!o.contiguous) {
    for (let i = 0; i < n; i++) {
      const d = dist(i);
      if (d <= limit) { weights[i] = weightOf(d); count++; }
    }
    return { weights, count, seed };
  }

  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  const visit = (i) => {
    if (seen[i]) return;
    seen[i] = 1;
    const d = dist(i);
    if (d > limit) return;
    weights[i] = weightOf(d); count++;
    // Soft-band pixels get a weight but do not spread further (keeps the edge tight).
    if (d <= tol) stack[sp++] = i;
  };
  visit(sy * width + sx);
  while (sp > 0) {
    const idx = stack[--sp];
    const px = idx % width, py = (idx - px) / width;
    if (px > 0) visit(idx - 1);
    if (px < width - 1) visit(idx + 1);
    if (py > 0) visit(idx - width);
    if (py < height - 1) visit(idx + width);
  }
  return { weights, count, seed };
}

/**
 * Apply a selection to the alpha channel in place.
 * @param {'remove'|'restore'|'keep'} action
 * @returns {number} pixels whose alpha changed
 */
export function applyWand(buffer, selection, action = 'remove') {
  if (!selection) return 0;
  const { data, width, height } = buffer;
  const { weights } = selection;
  let changed = 0;
  for (let i = 0, n = width * height; i < n; i++) {
    const w = weights[i];
    const idx = i * 4 + 3;
    const a = data[idx];
    let next = a;
    if (action === 'remove') next = Math.round(a * (255 - w) / 255);
    else if (action === 'restore') next = Math.round(a + (255 - a) * w / 255);
    else if (action === 'keep') next = Math.round(a * w / 255);
    if (next !== a) { data[idx] = next; changed++; }
  }
  return changed;
}
