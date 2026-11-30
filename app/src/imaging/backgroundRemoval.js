/**
 * Doodle World — automatic local background removal (spec §7.2).
 *
 * Tuned for the product's core case: marker/crayon drawings on plain paper
 * photographed under uneven light. Runs 100% inside the Host browser — no
 * uploads, no cloud APIs, no model downloads (fully offline).
 *
 * Smart flood-fill in CIELAB:
 *   1. Convert the image to CIE L*a*b* (D65). Distances there track perceived
 *      colour difference, and lightness can be down-weighted so soft shadows
 *      and lighting gradients on the paper are not mistaken for drawing.
 *   2. Pass A — *adaptive* paper seeding. Flood-fill (BFS) from the border.
 *      A pixel joins the paper region if it is close to the global paper
 *      colour OR if it differs only slightly from the neighbour it was reached
 *      from (relative difference, so smooth shading is followed) while staying
 *      within a drift cap. Sharp stroke edges have large neighbour steps, so
 *      the fill does not walk into the drawing.
 *   3. Pass B — local paper model. The paper pixels from pass A are averaged
 *      per grid cell and bilinearly interpolated, giving the expected paper
 *      colour at every pixel (vignetting, shadows, tinted light). Every pixel
 *      then gets its ΔE to ITS OWN local paper colour.
 *   4. Pass C — final flood-fill from the border over pixels whose local ΔE is
 *      below the relax tolerance. Strokes act as walls (dilated by `gapClose`
 *      pixels so tiny gaps in a drawn outline do not leak into the shape).
 *   5. Two-tier alpha ramp (strict → relax) for soft edges, 1px feather, and
 *      despeckle of tiny isolated islands.
 *   6. Metrics (foreground ratio, estimated paper colour, shading range) so the
 *      pipeline can flag low-quality results and offer the manual editor.
 *
 * Pure functions on {data,width,height} buffers — node-testable. A thin HTML5
 * Canvas wrapper (`removeBackgroundFromCanvas`) is provided for browser use.
 */

export const DEFAULT_BR_OPTS = {
  // Tolerances are in (lightness-weighted) CIELAB ΔE units.
  strictTolerance: 8,      // ΔE considered certainly-paper → transparent
  relaxTolerance: 22,      // end of the soft-edge band (alpha ramps 0 → 255)
  lightnessWeight: 0.55,   // <1 ignores shadows/lighting more than hue changes
  seedTolerance: 14,       // pass A: absolute closeness to global paper colour
  stepTolerance: 2.5,      // pass A: max ΔE vs the neighbour we came from
  driftTolerance: 30,      // pass A: hard cap from global colour for step growth
  shadingGrid: 16,         // local paper model resolution (cells along short side)
  gapClose: 1,             // close outline gaps up to 2*gapClose px (0 = off)
  enclosedPaper: 'transparent', // paper-coloured areas ENCLOSED by strokes:
                                // 'transparent' (cut-out look) | 'keep' (opaque)
  minSpeckArea: 24,        // opaque islands smaller than this many px are noise
  minForegroundRatio: 0.02,
  borderSampleStep: 3,
  maxSide: 1024,           // pipeline downsizes before calling for speed
};

/* ------------------------------------------------------------------ */
/* sRGB → CIELAB (D65)                                                  */
/* ------------------------------------------------------------------ */

const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const XN = 0.95047, ZN = 1.08883; // D65 white
const LAB_EPS = 216 / 24389, LAB_KAPPA = 24389 / 27;
const labF = (t) => (t > LAB_EPS ? Math.cbrt(t) : (LAB_KAPPA * t + 16) / 116);

/** @returns {[number, number, number]} [L*, a*, b*] for 0..255 sRGB input. */
export function rgbToLab(r, g, b) {
  const lr = SRGB_TO_LINEAR[r & 255], lg = SRGB_TO_LINEAR[g & 255], lb = SRGB_TO_LINEAR[b & 255];
  const x = 0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb;
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb;
  const z = 0.0193339 * lr + 0.1191920 * lg + 0.9503041 * lb;
  const fx = labF(x / XN), fy = labF(y), fz = labF(z / ZN);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Whole-image conversion into three planar Float32 arrays. */
function toLabPlanes(data, n) {
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const lr = SRGB_TO_LINEAR[data[p]], lg = SRGB_TO_LINEAR[data[p + 1]], lb = SRGB_TO_LINEAR[data[p + 2]];
    const fx = labF((0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / XN);
    const fy = labF(0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb);
    const fz = labF((0.0193339 * lr + 0.1191920 * lg + 0.9503041 * lb) / ZN);
    L[i] = 116 * fy - 16;
    A[i] = 500 * (fx - fy);
    B[i] = 200 * (fy - fz);
  }
  return { L, A, B };
}

/** Lightness-weighted CIELAB ΔE (CIE76 with a tunable lightness weight). */
function deltaE(L1, a1, b1, L2, a2, b2, wL) {
  const dl = (L1 - L2) * wL, da = a1 - a2, db = b1 - b2;
  return Math.sqrt(dl * dl + da * da + db * db);
}

/* ------------------------------------------------------------------ */
/* Global paper colour                                                  */
/* ------------------------------------------------------------------ */

function medianOf(arr) {
  arr.sort((a, b) => a - b);
  return arr[Math.floor(arr.length / 2)];
}

/** Robust (median) paper colour from the border ring, in RGB and LAB. */
function estimateBackground(pixels, step) {
  const { data, width, height } = pixels;
  const rs = [], gs = [], bs = [];
  const push = (x, y) => {
    const i = (y * width + x) * 4;
    rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
  };
  for (let x = 0; x < width; x += step) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y += step) { push(0, y); push(width - 1, y); }
  const r = medianOf(rs), g = medianOf(gs), b = medianOf(bs);
  const [L, a, bb] = rgbToLab(r, g, b);
  return { r, g, b, L, a, b_: bb };
}

/* ------------------------------------------------------------------ */
/* Pass A — adaptive paper seeding (relative-difference flood fill)     */
/* ------------------------------------------------------------------ */

function seedPaperMask(planes, width, height, bg, o) {
  const { L, A, B } = planes;
  const n = width * height;
  const wL = o.lightnessWeight;
  const mask = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;

  const tryJoin = (i, parent) => {
    if (mask[i]) return;
    const g = deltaE(L[i], A[i], B[i], bg.L, bg.a, bg.b_, wL);
    let ok = g <= o.seedTolerance;
    if (!ok && parent >= 0 && g <= o.driftTolerance) {
      // Relative difference: follow smooth shading, refuse sharp stroke edges.
      ok = deltaE(L[i], A[i], B[i], L[parent], A[parent], B[parent], wL) <= o.stepTolerance;
    }
    if (ok) { mask[i] = 1; queue[qt++] = i; }
  };

  for (let x = 0; x < width; x++) { tryJoin(x, -1); tryJoin((height - 1) * width + x, -1); }
  for (let y = 0; y < height; y++) { tryJoin(y * width, -1); tryJoin(y * width + width - 1, -1); }

  while (qh < qt) {
    const idx = queue[qh++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) tryJoin(idx - 1, idx);
    if (x < width - 1) tryJoin(idx + 1, idx);
    if (y > 0) tryJoin(idx - width, idx);
    if (y < height - 1) tryJoin(idx + width, idx);
  }
  return mask;
}

/* ------------------------------------------------------------------ */
/* Pass B — local paper model + per-pixel ΔE                            */
/* ------------------------------------------------------------------ */

function interpAxis(size, cells, cellSize) {
  const i0 = new Int32Array(size), i1 = new Int32Array(size), t = new Float32Array(size);
  for (let p = 0; p < size; p++) {
    const f = (p + 0.5) / cellSize - 0.5;
    let a = Math.floor(f);
    let tt = f - a;
    let b = a + 1;
    if (a < 0) { a = 0; b = 0; tt = 0; }
    if (b > cells - 1) { b = cells - 1; if (a > b) a = b; }
    i0[p] = a; i1[p] = b; t[p] = tt;
  }
  return { i0, i1, t };
}

/**
 * Average the pass-A paper pixels per grid cell, fill cells without enough
 * paper from their neighbours, then bilinearly interpolate. Returns the ΔE of
 * every pixel to the paper colour expected AT that pixel.
 */
function localPaperDeltaE(planes, mask, width, height, bg, o) {
  const { L, A, B } = planes;
  const wL = o.lightnessWeight;
  const cell = Math.max(8, Math.round(Math.min(width, height) / o.shadingGrid));
  const gw = Math.ceil(width / cell), gh = Math.ceil(height / cell);
  const cells = gw * gh;

  const sum = new Float64Array(cells * 3);
  const cnt = new Uint32Array(cells);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / cell) * gw;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!mask[i]) continue;
      const c = row + Math.floor(x / cell);
      sum[c * 3] += L[i]; sum[c * 3 + 1] += A[i]; sum[c * 3 + 2] += B[i];
      cnt[c]++;
    }
  }

  const cl = new Float32Array(cells * 3);
  const valid = new Uint8Array(cells);
  const minCount = Math.max(6, cell * cell * 0.12);
  let validCount = 0;
  for (let c = 0; c < cells; c++) {
    if (cnt[c] >= minCount) {
      cl[c * 3] = sum[c * 3] / cnt[c];
      cl[c * 3 + 1] = sum[c * 3 + 1] / cnt[c];
      cl[c * 3 + 2] = sum[c * 3 + 2] / cnt[c];
      valid[c] = 1; validCount++;
    }
  }
  if (validCount === 0) {
    for (let c = 0; c < cells; c++) { cl[c * 3] = bg.L; cl[c * 3 + 1] = bg.a; cl[c * 3 + 2] = bg.b_; valid[c] = 1; }
  } else {
    // Diffuse known cells into unknown ones (cells under the drawing).
    for (let pass = 0; pass < gw + gh && validCount < cells; pass++) {
      const add = [];
      for (let cy = 0; cy < gh; cy++) {
        for (let cx = 0; cx < gw; cx++) {
          const c = cy * gw + cx;
          if (valid[c]) continue;
          let sl = 0, sa = 0, sb = 0, k = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cx + dx, ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
              const nc = ny * gw + nx;
              if (!valid[nc]) continue;
              sl += cl[nc * 3]; sa += cl[nc * 3 + 1]; sb += cl[nc * 3 + 2]; k++;
            }
          }
          if (k) add.push([c, sl / k, sa / k, sb / k]);
        }
      }
      if (!add.length) break;
      for (const [c, l, a, b] of add) { cl[c * 3] = l; cl[c * 3 + 1] = a; cl[c * 3 + 2] = b; valid[c] = 1; validCount++; }
    }
  }

  let minL = Infinity, maxL = -Infinity;
  for (let c = 0; c < cells; c++) {
    if (cl[c * 3] < minL) minL = cl[c * 3];
    if (cl[c * 3] > maxL) maxL = cl[c * 3];
  }

  const ax = interpAxis(width, gw, cell);
  const ay = interpAxis(height, gh, cell);
  const dLocal = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const ry0 = ay.i0[y] * gw, ry1 = ay.i1[y] * gw, ty = ay.t[y];
    for (let x = 0; x < width; x++) {
      const c00 = (ry0 + ax.i0[x]) * 3, c10 = (ry0 + ax.i1[x]) * 3;
      const c01 = (ry1 + ax.i0[x]) * 3, c11 = (ry1 + ax.i1[x]) * 3;
      const tx = ax.t[x];
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const bl = cl[c00] * w00 + cl[c10] * w10 + cl[c01] * w01 + cl[c11] * w11;
      const ba = cl[c00 + 1] * w00 + cl[c10 + 1] * w10 + cl[c01 + 1] * w01 + cl[c11 + 1] * w11;
      const bb = cl[c00 + 2] * w00 + cl[c10 + 2] * w10 + cl[c01 + 2] * w01 + cl[c11 + 2] * w11;
      const i = y * width + x;
      dLocal[i] = deltaE(L[i], A[i], B[i], bl, ba, bb, wL);
    }
  }
  return { dLocal, shadingRange: Math.max(0, maxL - minL) };
}

/* ------------------------------------------------------------------ */
/* Pass C helpers                                                       */
/* ------------------------------------------------------------------ */

/** Chebyshev dilation of a 0/1 mask by r pixels (separable max filter). */
function dilate(mask, width, height, r) {
  if (r <= 0) return mask;
  const tmp = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      const a = Math.max(0, x - r), b = Math.min(width - 1, x + r);
      for (let k = a; k <= b; k++) tmp[row + k] = 1;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!tmp[y * width + x]) continue;
      const a = Math.max(0, y - r), b = Math.min(height - 1, y + r);
      for (let k = a; k <= b; k++) out[k * width + x] = 1;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Public API                                                           */
/* ------------------------------------------------------------------ */

/**
 * @param {{data:Uint8ClampedArray,width:number,height:number}} pixels
 * @param {Partial<typeof DEFAULT_BR_OPTS>} [opts]
 * @returns {{data:Uint8ClampedArray,width,height,metrics:object}}
 */
export function removeBackground(pixels, opts = {}) {
  const o = { ...DEFAULT_BR_OPTS, ...opts };
  const { width, height } = pixels;
  const n = width * height;
  const src = pixels.data;
  const out = new Uint8ClampedArray(src.length);
  out.set(src);

  const bg = estimateBackground(pixels, o.borderSampleStep);
  const planes = toLabPlanes(src, n);

  // Pass A + B: learn what the paper looks like at every pixel.
  const paperMask = seedPaperMask(planes, width, height, bg, o);
  const { dLocal, shadingRange } = localPaperDeltaE(planes, paperMask, width, height, bg, o);

  const strict = o.strictTolerance;
  const relax = o.relaxTolerance;

  // Walls = pixels clearly different from the local paper (drawing).
  const wall = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (dLocal[i] >= relax) wall[i] = 1;
  const barrier = dilate(wall, width, height, o.gapClose | 0);

  // Pass C: flood-fill from the border over non-barrier pixels.
  const connected = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  const enqueue = (idx) => {
    if (connected[idx] || barrier[idx]) return;
    connected[idx] = 1;
    queue[qt++] = idx;
  };
  for (let x = 0; x < width; x++) { enqueue(x); enqueue((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { enqueue(y * width); enqueue(y * width + width - 1); }
  while (qh < qt) {
    const idx = queue[qh++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(idx - 1);
    if (x < width - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - width);
    if (y < height - 1) enqueue(idx + width);
  }

  // Reclaim the paper band swallowed by the barrier dilation: walk back
  // `gapClose` steps from the connected region through the REAL (undilated)
  // non-wall pixels, so soft borders outside the drawing are still removed.
  for (let step = 0; step < (o.gapClose | 0); step++) {
    const grow = [];
    for (let i = 0; i < n; i++) {
      if (connected[i] || wall[i]) continue;
      const x = i % width;
      const y = (i - x) / width;
      if ((x > 0 && connected[i - 1]) || (x < width - 1 && connected[i + 1]) ||
          (y > 0 && connected[i - width]) || (y < height - 1 && connected[i + width])) grow.push(i);
    }
    for (const i of grow) connected[i] = 1;
  }

  // Final alpha.
  const keepEnclosed = o.enclosedPaper === 'keep';
  let fgCount = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const d = dLocal[i];
    let a;
    if (connected[i]) a = 0;
    else if (d <= strict) a = keepEnclosed ? 255 : 0;
    else if (d >= relax) a = 255;
    else a = keepEnclosed ? 255 : ((d - strict) / (relax - strict)) * 255;
    out[p + 3] = a;
    if (a > 128) fgCount++;
  }

  featherBoundary(out, width, height);
  const removed = removeSpecks(out, width, height, o.minSpeckArea);

  return {
    data: out,
    width,
    height,
    metrics: {
      foregroundRatio: fgCount / n,
      specksRemoved: removed,
      background: { r: bg.r, g: bg.g, b: bg.b },
      backgroundLab: { L: bg.L, a: bg.a, b: bg.b_ },
      shadingRange,
    },
  };
}

/**
 * HTML5 Canvas convenience wrapper: reads the canvas pixels, removes the
 * background, writes the result back (transparent PNG-ready) and returns metrics.
 * @param {HTMLCanvasElement|OffscreenCanvas} canvas
 */
export function removeBackgroundFromCanvas(canvas, opts = {}) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const res = removeBackground({ data: img.data, width: img.width, height: img.height }, opts);
  ctx.putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
  return res.metrics;
}

function featherBoundary(data, width, height) {
  const alphas = new Float32Array(width * height);
  for (let i = 0; i < alphas.length; i++) alphas[i] = data[i * 4 + 3];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const a = alphas[i];
      if (a === 0 || a === 255) continue;
      // Boundary pixel: average with neighbours to smooth stair-steps.
      let sum = a, n = 1;
      if (x > 0) { sum += alphas[i - 1]; n++; }
      if (x < width - 1) { sum += alphas[i + 1]; n++; }
      if (y > 0) { sum += alphas[i - width]; n++; }
      if (y < height - 1) { sum += alphas[i + width]; n++; }
      data[i * 4 + 3] = Math.round(sum / n);
    }
  }
}

function removeSpecks(data, width, height, minArea) {
  const visited = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let removed = 0;
  const isFg = (i) => data[i * 4 + 3] > 128;
  for (let start = 0; start < width * height; start++) {
    if (visited[start] || !isFg(start)) continue;
    let sp = 0;
    stack[sp++] = start;
    visited[start] = 1;
    const island = [];
    let touchesEdge = false;
    while (sp > 0) {
      const idx = stack[--sp];
      island.push(idx);
      const x = idx % width;
      const y = (idx - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesEdge = true;
      const push = (n) => { if (!visited[n] && isFg(n)) { visited[n] = 1; stack[sp++] = n; } };
      if (x > 0) push(idx - 1);
      if (x < width - 1) push(idx + 1);
      if (y > 0) push(idx - width);
      if (y < height - 1) push(idx + width);
    }
    if (island.length < minArea && !touchesEdge) {
      for (const idx of island) { data[idx * 4 + 3] = 0; removed++; }
    }
  }
  return removed;
}
