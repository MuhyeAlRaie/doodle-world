/**
 * Doodle World — transparent image optimization (spec §7.5).
 * Trims empty margins, resizes, and encodes to WebP (alpha preserved) with a
 * progressive quality ladder targeting 100–150 KB (preferred max 300 KB).
 * If WebP is unsupported or fails → PNG fallback with transparency, no
 * operator intervention.
 *
 * Pure decision helpers are exported for node tests; canvas work happens in
 * the browser-only `optimizeToWebp`.
 */

import { logDiagnostic } from '../core/errors.js';

export const OPTIMIZE_DEFAULTS = {
  targetMinKB: 100,
  targetMaxKB: 150,
  hardMaxKB: 300,
  maxDimension: 1024,
  qualityStart: 0.92,
  qualityMin: 0.35,
  qualityStep: 0.09,
  pngMaxBytes: 900 * 1024, // PNG fallback (e.g. iPhone Safari): shrink until it fits the upload limit
  pngMinDimension: 320,
};

/** Pure: find the opaque bounding box of an RGBA buffer. Returns null if fully transparent. */
export function alphaBBox(data, width, height, alphaThreshold = 8) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Pure: quality ladder from start downwards. */
export function qualityLadder({ qualityStart = 0.92, qualityMin = 0.35, qualityStep = 0.09 } = {}) {
  const ladder = [];
  for (let q = qualityStart; q >= qualityMin - 1e-9; q -= qualityStep) ladder.push(Number(q.toFixed(3)));
  return ladder;
}

/** Pure: pick the best candidate given the size targets. */
export function chooseCandidate(candidates, opts = {}) {
  const o = { ...OPTIMIZE_DEFAULTS, ...opts };
  const min = o.targetMinKB * 1024, max = o.targetMaxKB * 1024, hard = o.hardMaxKB * 1024;
  const inTarget = candidates.filter((c) => c.size >= min && c.size <= max);
  if (inTarget.length) return inTarget[0]; // highest quality within target band
  const underMax = candidates.filter((c) => c.size <= max);
  if (underMax.length) return underMax[0]; // highest quality that fits the preferred cap
  const underHard = candidates.filter((c) => c.size <= hard);
  if (underHard.length) return underHard[0];
  // Everything oversized: prefer the highest-quality attempt that is smallest,
  // never destroy quality below the ladder floor — the hard cap is "preferred",
  // not absolute (spec §7.5 "do not destroy drawing quality merely to hit a size").
  return candidates.reduce((best, c) => (c.size < best.size ? c : best), candidates[0]);
}

/**
 * Browser: full optimization of a transparent RGBA buffer.
 * @param {{data:Uint8ClampedArray,width,height}} pixels
 * @returns {Promise<{blob:Blob, mime:string, ext:string, width:number, height:number, quality:number|null, bytes:number, fallback?:boolean}>}
 */
export async function optimizeToWebp(pixels, opts = {}) {
  const o = { ...OPTIMIZE_DEFAULTS, ...opts };
  const trimmed = fitWithin(cropToBBox(pixels, o), o.maxDimension);

  const supportsWebp = canvasSupportsWebp();
  if (!supportsWebp) {
    // PNG is lossless and can be several MB for a photographed drawing, so step the
    // size down until it fits — otherwise the phone upload is rejected as too large.
    let img = trimmed;
    let png = await encodePixels(img, 'image/png', null);
    while (png.size > o.pngMaxBytes && Math.max(img.width, img.height) > o.pngMinDimension) {
      img = downscalePixels(img, Math.max(o.pngMinDimension, Math.round(Math.max(img.width, img.height) * 0.75)));
      png = await encodePixels(img, 'image/png', null);
    }
    logDiagnostic('warn', 'optimizer', 'WebP unsupported — PNG fallback', { width: img.width, height: img.height, bytes: png.size });
    return { ...png, ext: 'png', width: img.width, height: img.height, quality: null, fallback: true };
  }

  const candidates = [];
  for (const q of qualityLadder(o)) {
    const blob = await encodePixels(trimmed, 'image/webp', q);
    candidates.push({ ...blob, quality: q });
    if (blob.size <= o.targetMaxKB * 1024) break; // good enough — stop early
  }
  const chosen = chooseCandidate(candidates, o);
  if (chosen.size > o.hardMaxKB * 1024) {
    // One extra pass at half resolution before accepting an oversized file.
    const smaller = downscalePixels(trimmed, Math.round(Math.max(trimmed.width, trimmed.height) / 2));
    const retry = [];
    for (const q of qualityLadder(o)) {
      const blob = await encodePixels(smaller, 'image/webp', q);
      retry.push({ ...blob, quality: q });
      if (blob.size <= o.targetMaxKB * 1024) break;
    }
    const chosenRetry = chooseCandidate(retry, o);
    if (chosenRetry.size < chosen.size) {
      return { ...chosenRetry, ext: 'webp', width: smaller.width, height: smaller.height, fallback: false };
    }
  }
  return { ...chosen, ext: 'webp', width: trimmed.width, height: trimmed.height, fallback: false };
}

/** Browser support probe (cached). */
let _webpSupport = null;
export function canvasSupportsWebp() {
  if (_webpSupport !== null) return _webpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    _webpSupport = c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    _webpSupport = false;
  }
  return _webpSupport;
}

function cropToBBox(pixels, o) {
  const bbox = alphaBBox(pixels.data, pixels.width, pixels.height);
  if (!bbox) return pixels;
  let { x, y, w, h } = bbox;
  const pad = Math.max(6, Math.round(Math.min(w, h) * 0.02)); // breathing room
  x = Math.max(0, x - pad); y = Math.max(0, y - pad);
  w = Math.min(pixels.width - x, w + pad * 2);
  h = Math.min(pixels.height - y, h + pad * 2);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const srcStart = ((y + row) * pixels.width + x) * 4;
    out.set(pixels.data.subarray(srcStart, srcStart + w * 4), row * w * 4);
  }
  return { data: out, width: w, height: h };
}

function downscalePixels(pixels, targetMax) {
  const scale = Math.min(1, targetMax / Math.max(pixels.width, pixels.height));
  if (scale >= 1) return pixels;
  const w = Math.round(pixels.width * scale), h = Math.round(pixels.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const tmp = document.createElement('canvas');
  tmp.width = pixels.width; tmp.height = pixels.height;
  tmp.getContext('2d').putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tmp, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

async function encodePixels(pixels, mime, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width; canvas.height = pixels.height;
  canvas.getContext('2d').putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
  const blob = await new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('toBlob returned null'))),
        mime,
        quality ?? undefined
      );
    } catch (err) { reject(err); }
  });
  if (mime === 'image/webp' && blob && blob.type !== 'image/webp') {
    throw new Error('WebP encoding silently downgraded');
  }
  return { blob, mime: blob.type, size: blob.size };
}

/** Resize an RGBA buffer so max(w,h) <= maxDimension (browser canvas path). */
export function fitWithin(pixels, maxDimension) {
  if (Math.max(pixels.width, pixels.height) <= maxDimension) return pixels;
  return downscalePixels(pixels, maxDimension);
}
