/**
 * Doodle World — neural background removal (IMG.LY @imgly/background-removal,
 * ONNX model `isnet_quint8`, ~40 MB, runs 100 % in the browser via WASM).
 *
 * OFFLINE: the library, the ONNX runtime and the model are served from THIS
 * origin (app/vendor/imgly/ — produced by `npm run vendor:imgly`). Nothing is
 * fetched from IMG.LY's CDN. If the vendored files are missing, loading fails
 * once and the pipeline silently falls back to the local CIELAB flood-fill
 * engine (backgroundRemoval.js).
 *
 * LICENSE: @imgly/background-removal is AGPL-3.0 (commercial license available
 * from IMG.LY). See docs/ML_BACKGROUND_REMOVAL.md before shipping commercially.
 *
 * The model returns a soft matte. We keep the ORIGINAL pixels' RGB, take only
 * its alpha, sharpen it for drawings, fill enclosed holes (a white face inside
 * its outline stays solid) and despeckle.
 */

import { removeSpecks } from './backgroundRemoval.js';
import { logDiagnostic } from '../core/errors.js';

export const ML_DEFAULTS = {
  engine: 'auto',          // 'auto' = neural model when vendored, else CIELAB flood-fill; 'lab' = never use the model
  model: 'isnet_quint8',   // 'isnet_quint8' (~40 MB) | 'isnet_fp16' | 'isnet'
  device: 'cpu',           // 'cpu' (WASM, works everywhere) | 'gpu' (WebGPU if available)
  publicPath: null,        // null → <app>/vendor/imgly/data/
  alphaLow: 24,            // matte values ≤ low → transparent
  alphaHigh: 216,          // matte values ≥ high → opaque (sharpens soft edges)
  fillHoles: true,         // keep enclosed areas (white faces) solid
  maxEnclosedFraction: 0.85,
  minSpeckArea: 24,
};

/* ------------------------------------------------------------------ */
/* Loader (injectable for tests)                                        */
/* ------------------------------------------------------------------ */

const defaultLoader = () => import(new URL('../../vendor/imgly/imgly.bundle.js', import.meta.url).href);
let loader = defaultLoader;
let lib = null;
let failure = null;

/** Test hook. */
export function _setLoaderForTests(fn) { loader = fn || defaultLoader; lib = null; failure = null; }
let decoder = null;
export function _setDecoderForTests(fn) { decoder = fn; }

export async function loadMl() {
  if (lib) return lib;
  if (failure) throw failure;
  try {
    const m = await loader();
    const removeBackground = m.removeBackground || m.default;
    if (typeof removeBackground !== 'function') throw new Error('imgly bundle has no removeBackground export');
    lib = { removeBackground, preload: m.preload };
    return lib;
  } catch (err) {
    failure = err instanceof Error ? err : new Error(String(err));
    logDiagnostic('warn', 'ml-removal', 'Neural engine unavailable — using flood-fill fallback', { error: String(failure.message || failure) });
    throw failure;
  }
}

export function resolvePublicPath(cfg) {
  if (cfg.publicPath) return cfg.publicPath.endsWith('/') ? cfg.publicPath : `${cfg.publicPath}/`;
  return new URL('../../vendor/imgly/data/', import.meta.url).href;
}

function libConfig(cfg) {
  return {
    publicPath: resolvePublicPath(cfg),
    model: cfg.model,
    device: cfg.device,
    debug: false,
    output: { format: 'image/png', quality: 1 },
  };
}

/** Download/initialise the model ahead of the first capture (non-blocking, never throws). */
export async function warmUp(partialCfg = {}) {
  const cfg = { ...ML_DEFAULTS, ...partialCfg };
  if (cfg.engine === 'lab') return false;
  try {
    const m = await loadMl();
    if (typeof m.preload === 'function') await m.preload(libConfig(cfg));
    return true;
  } catch { return false; }
}

/* ------------------------------------------------------------------ */
/* Matte → alpha                                                        */
/* ------------------------------------------------------------------ */

async function decodeAlpha(blob, width, height) {
  if (decoder) return decoder(blob, width, height);
  const bitmap = await createImageBitmap(blob);
  try {
    let ctx;
    if (typeof OffscreenCanvas !== 'undefined') ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    else {
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      ctx = c.getContext('2d', { willReadFrequently: true });
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const px = ctx.getImageData(0, 0, width, height).data;
    const a = new Uint8ClampedArray(width * height);
    for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3];
    return a;
  } finally {
    bitmap.close?.();
  }
}

/**
 * Pure post-processing of a matte: original RGB + sharpened alpha, optional
 * hole filling, despeckle, metrics.
 * @param {{data:Uint8ClampedArray,width:number,height:number}} pixels
 * @param {Uint8ClampedArray} matte  width*height alpha values from the model
 */
export function applyMlMask(pixels, matte, opts = {}) {
  const o = { ...ML_DEFAULTS, ...opts };
  const { width, height } = pixels;
  const n = width * height;
  const out = new Uint8ClampedArray(pixels.data);
  const span = Math.max(1, o.alphaHigh - o.alphaLow);
  for (let i = 0; i < n; i++) {
    const a = (matte[i] - o.alphaLow) / span;
    out[i * 4 + 3] = a <= 0 ? 0 : a >= 1 ? 255 : Math.round(a * 255);
  }

  let holesFilled = 0;
  if (o.fillHoles) {
    // Outside = non-foreground pixels reachable from the border.
    const outside = new Uint8Array(n);
    const stack = new Int32Array(n);
    let sp = 0;
    const seed = (i) => { if (!outside[i] && out[i * 4 + 3] <= 128) { outside[i] = 1; stack[sp++] = i; } };
    for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x); }
    for (let y = 0; y < height; y++) { seed(y * width); seed(y * width + width - 1); }
    while (sp > 0) {
      const idx = stack[--sp];
      const x = idx % width, y = (idx - x) / width;
      if (x > 0) seed(idx - 1);
      if (x < width - 1) seed(idx + 1);
      if (y > 0) seed(idx - width);
      if (y < height - 1) seed(idx + width);
    }
    // Remaining non-foreground pixels are enclosed → label components, fill the small enough ones.
    const seen = new Uint8Array(n);
    const members = new Int32Array(n);
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0] || outside[s0] || out[s0 * 4 + 3] > 128) continue;
      let cnt = 0; sp = 0;
      stack[sp++] = s0; seen[s0] = 1;
      while (sp > 0) {
        const idx = stack[--sp];
        members[cnt++] = idx;
        const x = idx % width, y = (idx - x) / width;
        const push = (j) => { if (!seen[j] && !outside[j] && out[j * 4 + 3] <= 128) { seen[j] = 1; stack[sp++] = j; } };
        if (x > 0) push(idx - 1);
        if (x < width - 1) push(idx + 1);
        if (y > 0) push(idx - width);
        if (y < height - 1) push(idx + width);
      }
      if (cnt <= o.maxEnclosedFraction * n) {
        for (let k = 0; k < cnt; k++) out[members[k] * 4 + 3] = 255;
        holesFilled += cnt;
      }
    }
  }

  const specksRemoved = removeSpecks(out, width, height, o.minSpeckArea);
  let fg = 0;
  for (let i = 0; i < n; i++) if (out[i * 4 + 3] > 128) fg++;
  return {
    data: out,
    width,
    height,
    metrics: { engine: 'ml', model: o.model, foregroundRatio: fg / n, specksRemoved, holesFilled },
  };
}

/**
 * Run the neural model on an opaque RGBA buffer.
 * @throws if the vendored engine is unavailable or inference fails
 */
export async function removeBackgroundML(pixels, partialCfg = {}) {
  const cfg = { ...ML_DEFAULTS, ...partialCfg };
  const m = await loadMl();
  const { width, height } = pixels;
  const input = typeof ImageData !== 'undefined'
    ? new ImageData(new Uint8ClampedArray(pixels.data), width, height)
    : { data: new Uint8ClampedArray(pixels.data), width, height };
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const blob = await m.removeBackground(input, libConfig(cfg));
  const matte = await decodeAlpha(blob, width, height);
  const res = applyMlMask(pixels, matte, cfg);
  res.metrics.inferenceMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
  return res;
}
