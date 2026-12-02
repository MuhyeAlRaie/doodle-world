/**
 * Doodle World — automatic local background removal (spec §7.2).
 *
 * Tuned for the product's core case: marker/crayon drawings on plain paper
 * photographed under uneven light. Runs 100% inside the Host browser — no
 * uploads, no cloud APIs, no model downloads (fully offline).
 *
 * Smart flood-fill in CIELAB:
 *   0. Paper colour = the brightest DOMINANT colour cluster of the whole image
 *      (robust to a dark table strip or shadow on the border), not a border median.
 *   1. Convert to CIE L*a*b* (D65). Distances there track perceived colour
 *      difference; lightness is down-weighted so soft shadows and lighting
 *      gradients are not mistaken for drawing.
 *   2. Pass A — adaptive paper seeding. Flood-fill (BFS) from a seed ring
 *      (the image border, or an inset ring when the border is contaminated).
 *      A pixel joins the paper if it is close to the global paper colour OR
 *      differs only slightly from the neighbour it was reached from (relative
 *      difference — follows smooth shading, refuses sharp stroke edges).
 *   3. Pass B — local paper model: paper pixels are averaged per grid cell and
 *      bilinearly interpolated, so every pixel gets its ΔE to the paper colour
 *      expected AT that pixel (vignetting, shadows, tinted light).
 *   4. Printed ruling (notebook lines / margin) — thin, long, straight lines on
 *      the paper — is detected and erased so it is not mistaken for drawing.
 *   5. Pass C — final flood-fill from the seed ring. Strokes are walls, dilated
 *      by `gapClose` px (auto-scaled) so gaps in a drawn outline do not leak.
 *   6. Paper-coloured areas ENCLOSED by strokes (a white face inside its
 *      outline) are kept opaque in 'auto' mode, unless they are page-sized
 *      (a frame drawn around the page), so characters are solid, not hollow.
 *   7. Two-tier alpha ramp, border-strip cleanup, 1px feather, despeckle.
 *   8. Metrics (foreground ratio, paper colour, shading range) feed the
 *      pipeline's quality gate (too faint AND too full).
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
  gapClose: 'auto',        // close outline gaps up to 2*gapClose px: number | 'auto' (≈1.2% of the short side, 1–8 px) | 0 = off
  enclosedPaper: 'auto',   // paper-coloured areas ENCLOSED by strokes:
                           //   'auto' keep them opaque unless page-sized,
                           //   'keep' always opaque, 'transparent' cut-out look
  maxEnclosedFraction: 0.85, // 'auto': enclosed areas bigger than this share of the image are background
  removeRuling: true,      // erase printed notebook lines / margins
  minSpeckArea: 24,        // opaque islands smaller than this many px are noise
  minForegroundRatio: 0.02,
  maxForegroundRatio: 0.85, // above this the result is almost certainly "paper kept" → pipeline flags it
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
export function toLabPlanes(data, n) {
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

/** Median colour of the border ring (fallback when no dominant cluster exists). */
function borderMedian(pixels, step) {
  const { data, width, height } = pixels;
  const rs = [], gs = [], bs = [];
  const push = (x, y) => {
    const i = (y * width + x) * 4;
    rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
  };
  for (let x = 0; x < width; x += step) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y += step) { push(0, y); push(width - 1, y); }
  return { r: medianOf(rs), g: medianOf(gs), b: medianOf(bs) };
}

/**
 * Paper colour = the BRIGHTEST dominant colour cluster in the whole image.
 * Coarse LAB histogram (5-unit bins, 3×3×3 smoothing so sensor noise does not
 * split the paper across bins); clusters under 12 % of the image are ignored.
 * This ignores a dark table strip / shadow on the border that would poison a
 * border median.
 */
function estimateBackground(pixels, planes, o) {
  const { data, width, height } = pixels;
  const n = width * height;
  const { L, A, B } = planes;
  const BL = 5, BAB = 5, NL = 21, NAB = 26, OFF = 64;
  const bins = NL * NAB * NAB;
  const cnt = new Uint32Array(bins);
  const sL = new Float64Array(bins), sA = new Float64Array(bins), sB = new Float64Array(bins);
  const sR = new Float64Array(bins), sG = new Float64Array(bins), sBl = new Float64Array(bins);
  const bin = new Int32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const li = Math.min(NL - 1, Math.max(0, Math.floor(L[i] / BL)));
    const ai = Math.min(NAB - 1, Math.max(0, Math.floor((A[i] + OFF) / BAB)));
    const bi = Math.min(NAB - 1, Math.max(0, Math.floor((B[i] + OFF) / BAB)));
    const k = (li * NAB + ai) * NAB + bi;
    bin[i] = k; cnt[k]++;
    sL[k] += L[i]; sA[k] += A[i]; sB[k] += B[i];
    sR[k] += data[p]; sG[k] += data[p + 1]; sBl[k] += data[p + 2];
  }
  const score = new Uint32Array(bins);
  const used = [];
  for (let li = 0; li < NL; li++) for (let ai = 0; ai < NAB; ai++) for (let bi = 0; bi < NAB; bi++) {
    const k = (li * NAB + ai) * NAB + bi;
    if (!cnt[k]) continue;
    let sc = 0;
    for (let dl = -1; dl <= 1; dl++) for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) {
      const l2 = li + dl, a2 = ai + da, b2 = bi + db;
      if (l2 < 0 || a2 < 0 || b2 < 0 || l2 >= NL || a2 >= NAB || b2 >= NAB) continue;
      sc += cnt[(l2 * NAB + a2) * NAB + b2];
    }
    score[k] = sc; used.push(k);
  }
  used.sort((x, y) => score[y] - score[x]);
  const thr = n * 0.12;
  const peaks = [];
  const suppressed = new Set();
  const decode = (k) => { const bi = k % NAB; const r = (k - bi) / NAB; const ai = r % NAB; return [(r - ai) / NAB, ai, bi]; };
  for (const k of used) {
    if (score[k] < thr || peaks.length >= 4) break;
    if (suppressed.has(k)) continue;
    peaks.push(k);
    const [l0, a0, b0] = decode(k);
    for (let dl = -2; dl <= 2; dl++) for (let da = -2; da <= 2; da++) for (let db = -2; db <= 2; db++) {
      suppressed.add(((l0 + dl) * NAB + (a0 + da)) * NAB + (b0 + db));
    }
  }
  if (!peaks.length) {
    const m = borderMedian(pixels, o.borderSampleStep);
    const [l, a, b] = rgbToLab(m.r, m.g, m.b);
    return { r: m.r, g: m.g, b: m.b, L: l, a, b_: b, source: 'border' };
  }
  // Pick the paper among the dominant clusters. Paper is (a) bright and (b) what
  // the border mostly shows; a big pale fill (yellow highlighter) can match the
  // paper's lightness, so border presence breaks the tie, and clusters far darker
  // than the brightest one (table, ink) are never candidates.
  const peakL = peaks.map((k) => sL[k] / cnt[k]);
  const maxL = Math.max(...peakL);
  const ringCount = peaks.map(() => 0);
  let ringTotal = 0;
  const peakCells = peaks.map(decode);
  forEachRingPixel(width, height, 0, (x, y) => {
    const k = bin[y * width + x];
    const [l1, a1, b1] = decode(k);
    ringTotal++;
    for (let pi = 0; pi < peaks.length; pi++) {
      const [l0, a0, b0] = peakCells[pi];
      if (Math.abs(l1 - l0) <= 2 && Math.abs(a1 - a0) <= 2 && Math.abs(b1 - b0) <= 2) { ringCount[pi]++; break; }
    }
  });
  let best = -1, bestFrac = 0.25;
  for (let pi = 0; pi < peaks.length; pi++) {
    if (peakL[pi] < maxL - 25) continue;
    const f = ringTotal ? ringCount[pi] / ringTotal : 0;
    if (f >= bestFrac) { bestFrac = f; best = pi; }
  }
  if (best < 0) best = peakL.indexOf(maxL);
  best = peaks[best];
  const [l0, a0, b0] = decode(best);
  let c = 0, tl = 0, ta = 0, tb = 0, tr = 0, tg = 0, tbl = 0;
  for (let dl = -1; dl <= 1; dl++) for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) {
    const l2 = l0 + dl, a2 = a0 + da, b2 = b0 + db;
    if (l2 < 0 || a2 < 0 || b2 < 0 || l2 >= NL || a2 >= NAB || b2 >= NAB) continue;
    const k = (l2 * NAB + a2) * NAB + b2;
    c += cnt[k]; tl += sL[k]; ta += sA[k]; tb += sB[k]; tr += sR[k]; tg += sG[k]; tbl += sBl[k];
  }
  return { r: Math.round(tr / c), g: Math.round(tg / c), b: Math.round(tbl / c), L: tl / c, a: ta / c, b_: tb / c, source: 'cluster' };
}

/**
 * Choose the inset (px) of the seed ring. Normally 0 (the very border). When
 * the border is polluted (table strip, paper edge, shadow) the ring moves
 * inward to the first depth where most of it looks like paper.
 */
function chooseSeedInset(planes, width, height, bg, o) {
  const { L, A, B } = planes;
  const m = Math.min(width, height);
  const depths = [0, Math.ceil(m * 0.015), Math.ceil(m * 0.03), Math.ceil(m * 0.06), Math.ceil(m * 0.1)];
  let bestD = 0, bestF = -1;
  for (const d of depths) {
    if (d * 2 >= m - 2) break;
    let tot = 0, ok = 0;
    const test = (x, y) => {
      const i = y * width + x; tot++;
      if (deltaE(L[i], A[i], B[i], bg.L, bg.a, bg.b_, o.lightnessWeight) <= o.seedTolerance) ok++;
    };
    for (let x = d; x < width - d; x++) { test(x, d); test(x, height - 1 - d); }
    for (let y = d; y < height - d; y++) { test(d, y); test(width - 1 - d, y); }
    const f = tot ? ok / tot : 0;
    if (f >= 0.6) return d;
    if (f > bestF) { bestF = f; bestD = d; }
  }
  return bestD;
}

/** Visit every pixel of the seed ring at inset d. */
function forEachRingPixel(width, height, d, fn) {
  for (let x = d; x < width - d; x++) { fn(x, d); fn(x, height - 1 - d); }
  for (let y = d; y < height - d; y++) { fn(d, y); fn(width - 1 - d, y); }
}

/* ------------------------------------------------------------------ */
/* Pass A — adaptive paper seeding (relative-difference flood fill)     */
/* ------------------------------------------------------------------ */

function seedPaperMask(planes, width, height, bg, o, inset) {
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

  forEachRingPixel(width, height, inset, (x, y) => tryJoin(y * width + x, -1));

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

/**
 * Erase printed ruling (notebook lines, margins): thin, long, straight bands.
 * A band is a run of consecutive rows (or columns) in which at least half of
 * the pixels are "wall" and whose thickness is small. Only band pixels whose
 * outside neighbours are paper are cleared, so a drawing crossing a line keeps
 * its ink. Cleared pixels are repainted from the paper on both sides.
 * @returns {number} number of ruling pixels erased
 */
function eraseRuling(src, wall, width, height) {
  const m = Math.min(width, height);
  const maxThick = Math.max(3, Math.round(m * 0.007));
  let erased = 0;

  // Ruled paper = several parallel lines. One or two long thin lines are a
  // deliberate drawing (frame, ground line) and are left alone.
  const MIN_PARALLEL = 3;

  const erase = (horizontal, minBands) => {
    const major = horizontal ? height : width;   // number of rows (or columns)
    const span = horizontal ? width : height;    // pixels per row (or column)
    const at = (u, v) => (horizontal ? u * width + v : v * width + u); // u = row/col, v = along it
    const qualifies = new Uint8Array(major);
    for (let u = 0; u < major; u++) {
      let c = 0;
      for (let v = 0; v < span; v++) if (wall[at(u, v)]) c++;
      if (c >= span * 0.5) qualifies[u] = 1;
    }
    // Collect the thin bands first; erase only when they form a ruled pattern.
    const bands = [];
    for (let r = 0; r < major;) {
      if (!qualifies[r]) { r++; continue; }
      let e2 = r;
      while (e2 + 1 < major && qualifies[e2 + 1]) e2++;
      if (e2 - r + 1 <= maxThick) bands.push([r, e2]);
      r = e2 + 1;
    }
    if (bands.length < minBands) return bands.length;
    let u = 0;
    while (u < major) {
      if (!qualifies[u]) { u++; continue; }
      let e = u;
      while (e + 1 < major && qualifies[e + 1]) e++;
      const thick = e - u + 1;
      // A band touching the image edge uses its single inner neighbour on both sides.
      const before = u - 1 >= 0 ? u - 1 : e + 1;
      const after = e + 1 < major ? e + 1 : u - 1;
      if (thick <= maxThick && before >= 0 && before < major && after >= 0 && after < major) {
        let lr = 0, lg = 0, lb = 0, ln = 0;   // mean ink colour of the clean line pixels
        let pr = 0, pg = 0, pb = 0;           // mean repainted (paper) colour
        for (let v = 0; v < span; v++) {
          // Pass 1: erase where BOTH outer neighbours are paper → an isolated printed line.
          if (wall[at(before, v)] || wall[at(after, v)]) continue;
          for (let k = u; k <= e; k++) {
            const idx = at(k, v);
            if (!wall[idx]) continue;
            lr += src[idx * 4]; lg += src[idx * 4 + 1]; lb += src[idx * 4 + 2]; ln++;
            wall[idx] = 0; erased++;
            const t = after === before ? 0 : (k - before) / (after - before);
            const ib = at(before, v) * 4, ia = at(after, v) * 4, io = idx * 4;
            for (let ch = 0; ch < 3; ch++) src[io + ch] = Math.round(src[ib + ch] * (1 - t) + src[ia + ch] * t);
            pr += src[io]; pg += src[io + 1]; pb += src[io + 2];
          }
        }
        if (ln > 0) {
          // Pass 2: leftover band pixels (beside a drawing) that have the SAME ink colour
          // as the line are the line too — erase them; real ink has a different colour.
          lr /= ln; lg /= ln; lb /= ln; pr = Math.round(pr / ln); pg = Math.round(pg / ln); pb = Math.round(pb / ln);
          for (let v = 0; v < span; v++) {
            for (let k = u; k <= e; k++) {
              const idx = at(k, v);
              if (!wall[idx]) continue;
              const dr = src[idx * 4] - lr, dg = src[idx * 4 + 1] - lg, db = src[idx * 4 + 2] - lb;
              if (dr * dr + dg * dg + db * db > 28 * 28) continue;
              wall[idx] = 0; erased++;
              src[idx * 4] = pr; src[idx * 4 + 1] = pg; src[idx * 4 + 2] = pb;
            }
          }
        }
      }
      u = e + 1;
    }
    return bands.length;
  };

  const horizontalBands = erase(true, MIN_PARALLEL);                       // rules
  erase(false, horizontalBands >= MIN_PARALLEL ? 1 : MIN_PARALLEL);        // margin / grid
  return erased;
}

/** Label non-connected, non-wall pixels into components; flag those to keep. */
function markEnclosedPaper(connected, wall, width, height, mode, maxFraction) {
  const n = width * height;
  const keep = new Uint8Array(n);
  if (mode === 'transparent') return keep;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const members = new Int32Array(n);
  for (let s0 = 0; s0 < n; s0++) {
    if (seen[s0] || connected[s0] || wall[s0]) continue;
    let sp = 0, cnt = 0;
    stack[sp++] = s0; seen[s0] = 1;
    while (sp > 0) {
      const idx = stack[--sp];
      members[cnt++] = idx;
      const x = idx % width;
      const y = (idx - x) / width;
      const push = (j) => { if (!seen[j] && !connected[j] && !wall[j]) { seen[j] = 1; stack[sp++] = j; } };
      if (x > 0) push(idx - 1);
      if (x < width - 1) push(idx + 1);
      if (y > 0) push(idx - width);
      if (y < height - 1) push(idx + width);
    }
    if (mode === 'keep' || cnt <= maxFraction * n) {
      for (let k = 0; k < cnt; k++) keep[members[k]] = 1;
    }
  }
  return keep;
}

/**
 * When the seed ring had to move inward (dark table strip / paper edge around
 * the crop), opaque pixels inside that outer band that are NOT attached to the
 * drawing are strip leftovers → remove them.
 */
function clearBorderStrip(out, width, height, inset) {
  if (inset <= 0) return 0;
  const n = width * height;
  const dist = (x, y) => Math.min(x, y, width - 1 - x, height - 1 - y);
  const reached = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (out[i * 4 + 3] > 128 && dist(x, y) >= inset) { reached[i] = 1; stack[sp++] = i; }
  }
  while (sp > 0) {
    const idx = stack[--sp];
    const x = idx % width;
    const y = (idx - x) / width;
    const push = (j) => { if (!reached[j] && out[j * 4 + 3] > 128) { reached[j] = 1; stack[sp++] = j; } };
    if (x > 0) push(idx - 1);
    if (x < width - 1) push(idx + 1);
    if (y > 0) push(idx - width);
    if (y < height - 1) push(idx + width);
  }
  let cleared = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (dist(x, y) >= inset) continue;
    const i = y * width + x;
    if (out[i * 4 + 3] > 0 && !reached[i]) { out[i * 4 + 3] = 0; cleared++; }
  }
  return cleared;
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

  const planes = toLabPlanes(src, n);
  const bg = estimateBackground(pixels, planes, o);

  const m = Math.min(width, height);
  const gap = o.gapClose === 'auto' ? Math.max(1, Math.min(8, Math.round(m * 0.012))) : (o.gapClose | 0);
  // Seed ring depth: 0 on a clean border; otherwise just inside the polluted
  // strip PLUS the wall-dilation radius (so the seeds are not walled in).
  const baseInset = chooseSeedInset(planes, width, height, bg, o);
  const inset = baseInset > 0 ? Math.min(baseInset + gap, Math.max(0, Math.floor(m / 2) - 2)) : 0;

  // Pass A + B: learn what the paper looks like at every pixel.
  const paperMask = seedPaperMask(planes, width, height, bg, o, inset);
  const { dLocal, shadingRange } = localPaperDeltaE(planes, paperMask, width, height, bg, o);

  const strict = o.strictTolerance;
  const relax = o.relaxTolerance;

  // Walls = pixels clearly different from the local paper (drawing).
  const wall = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (dLocal[i] >= relax) wall[i] = 1;

  // Printed ruling is paper, not drawing → erase before the fill.
  const rulingErased = o.removeRuling ? eraseRuling(out, wall, width, height) : 0;

  const barrier = dilate(wall, width, height, gap);

  // Pass C: flood-fill from the seed ring over non-barrier pixels.
  const connected = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  const enqueue = (idx) => {
    if (connected[idx] || barrier[idx]) return;
    connected[idx] = 1;
    queue[qt++] = idx;
  };
  forEachRingPixel(width, height, inset, (x, y) => enqueue(y * width + x));
  while (qh < qt) {
    const idx = queue[qh++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(idx - 1);
    if (x < width - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - width);
    if (y < height - 1) enqueue(idx + width);
  }
  // Outside the seed ring (strip area) everything paper-like is background too.
  if (inset > 0) {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (Math.min(x, y, width - 1 - x, height - 1 - y) >= inset) continue;
      const i = y * width + x;
      if (!wall[i]) connected[i] = 1;
    }
  }

  // Reclaim the paper band swallowed by the barrier dilation: walk back `gap`
  // steps from the connected region through the REAL (undilated) non-wall pixels.
  for (let step = 0; step < gap; step++) {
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

  const keepEnclosed = markEnclosedPaper(connected, wall, width, height, o.enclosedPaper, o.maxEnclosedFraction);

  // Final alpha.
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const d = dLocal[i];
    let a;
    if (connected[i]) a = 0;
    else if (wall[i] || d >= relax) a = 255;
    else if (keepEnclosed[i]) a = 255;
    else if (d <= strict) a = 0;
    else a = ((d - strict) / (relax - strict)) * 255;
    out[p + 3] = a;
  }

  const stripCleared = clearBorderStrip(out, width, height, inset);

  featherBoundary(out, width, height);
  const removed = removeSpecks(out, width, height, o.minSpeckArea);

  let fgCount = 0;
  for (let i = 0; i < n; i++) if (out[i * 4 + 3] > 128) fgCount++;

  return {
    data: out,
    width,
    height,
    metrics: {
      foregroundRatio: fgCount / n,
      specksRemoved: removed,
      background: { r: bg.r, g: bg.g, b: bg.b },
      backgroundLab: { L: bg.L, a: bg.a, b: bg.b_ },
      backgroundSource: bg.source,
      shadingRange,
      seedInset: inset,
      borderStripCleared: stripCleared,
      rulingErased,
      gapClose: gap,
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

export function removeSpecks(data, width, height, minArea) {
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
