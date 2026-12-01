/**
 * Doodle World — capture-to-character pipeline orchestrator (spec §7, §8).
 *
 * Full automatic sequence, all local:
 *   full frame → perspective-corrected paper → upright rotation →
 *   background removal → quality gate → trim/resize → WebP (PNG fallback)
 *
 * Guarantees:
 *   - Throwing a DoodleError never removes existing characters (the capacity
 *     manager only acts AFTER a fully successful pipeline + render).
 *   - Every temporary buffer is released; no object URL leaks (spec §7.6).
 */

import { DoodleError, ErrorCode, logDiagnostic } from '../core/errors.js';
import { detectPaper } from '../camera/paperDetector.js';
import { solveHomography, warpPerspective, rotatePixels } from './homography.js';
import { runRemoval } from './removalEngine.js';
import { optimizeToWebp, fitWithin, alphaBBox } from './optimizer.js';

export const PIPELINE_TIMEOUT_MS = 20000;

/**
 * @param {ImageData|{data,width,height}} fullFrame captured camera frame (full res)
 * @param {object} detection detection result from paperDetector.detectPaper at low res
 * @param {object} opts { detectScale, maxSide, br, ml, optimizer, timeoutMs } — `ml` selects the neural engine (see mlRemoval.js)
 * @returns {Promise<{pixels:{data,width,height}, blob:Blob, mime, ext, width, height, quality, bytes, metrics, usedEditor?}>}
 */
export async function processCapture(fullFrame, detection, opts = {}) {
  const o = {
    detectScale: detection?._detectScale || 1, // low-res → full-res multiplier
    maxSide: 1400,
    warpMaxSide: 2200, // phone-size sources: warp straight to this bound instead of the full quad size
    timeoutMs: PIPELINE_TIMEOUT_MS,
    br: {},
    ml: {},
    optimizer: {},
    ...opts,
  };

  return withTimeout(async () => {
    // 1) Scale detection corners to full-res coordinates.
    if (!detection?.corners) throw new DoodleError(ErrorCode.CROP_FAILED, { details: 'no paper corners' });
    const s = o.detectScale;
    const corners = Object.fromEntries(
      Object.entries(detection.corners).map(([k, p]) => [k, { x: p.x * s, y: p.y * s }])
    );

    // 2) Destination rectangle sized from the quad's edge lengths (preserve aspect).
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const top = dist(corners.tl, corners.tr);
    const bottom = dist(corners.bl, corners.br);
    const left = dist(corners.tl, corners.bl);
    const right = dist(corners.tr, corners.br);
    let outW = Math.max(64, Math.round((top + bottom) / 2));
    let outH = Math.max(64, Math.round((left + right) / 2));
    // A 12 MP phone photo makes the paper quad ~3000 px wide. Sample it directly at a
    // bounded size (still above the 1400 px working size): faster, less memory, same detail.
    const shrink = Math.min(1, o.warpMaxSide / Math.max(outW, outH));
    if (shrink < 1) { outW = Math.max(64, Math.round(outW * shrink)); outH = Math.max(64, Math.round(outH * shrink)); }

    // 3) Perspective correction (spec §7.1 step 3-4).
    const dst = [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }];
    const H = solveHomography([corners.tl, corners.tr, corners.br, corners.bl], dst);
    if (!H) throw new DoodleError(ErrorCode.CROP_FAILED, { details: 'degenerate quad' });
    let paper = warpPerspective(fullFrame, H, outW, outH);

    // 4) Upright rotation from the detected top-edge angle.
    if (Math.abs(detection.rotationDeg) > 0.5) {
      paper = rotatePixels(paper, -detection.rotationDeg);
    }

    // 5) Downscale large captures for the removal/optimization stages.
    paper = fitWithin(paper, o.maxSide);
    logDiagnostic('info', 'pipeline', 'paper extracted', { w: paper.width, h: paper.height });

    // 6) Background removal — neural model (IMG.LY isnet_quint8, vendored/offline)
    //    when available, otherwise the local CIELAB flood-fill engine.
    const { result: brResult, engine, fallbackReason } = await runRemoval(paper, { br: o.br, ml: o.ml });
    const fg = brResult.metrics.foregroundRatio;
    logDiagnostic('info', 'pipeline', 'background removed', {
      engine, fallbackReason, fgRatio: Number(fg.toFixed(4)),
    });

    // 7) Quality gate — faint/empty results go to the manual editor instead of
    //    being silently accepted (spec §7.2/§7.3).
    //    Too faint (almost nothing kept) AND too full (almost the whole paper kept,
    //    e.g. a polluted border) are both flagged.
    if (fg < (o.br.minForegroundRatio ?? 0.02) || fg > (o.br.maxForegroundRatio ?? 0.85)) {
      const err = new DoodleError(ErrorCode.BG_REMOVAL_LOW_QUALITY, { details: { fgRatio: fg }, recoverable: true });
      err.offerEditor = true;
      err.result = { pixels: brResult, metrics: brResult.metrics };
      throw err;
    }

    // 8) Optimize → WebP (PNG fallback handled inside optimizer).
    const optimized = await optimizeToWebp(brResult, o.optimizer);
    logDiagnostic('info', 'pipeline', 'optimized', {
      mime: optimized.mime, kb: Math.round(optimized.size / 1024), q: optimized.quality,
    });

    return {
      pixels: brResult,
      blob: optimized.blob,
      mime: optimized.mime,
      ext: optimized.ext,
      width: optimized.width,
      height: optimized.height,
      quality: optimized.quality,
      bytes: optimized.size,
      metrics: brResult.metrics,
      pngFallback: !!optimized.fallback,
    };
  }, o.timeoutMs);
}

/** Detect paper on an ImageData at low resolution; returns detection with scale metadata. */
export function detectOnFrame(frameImageData, opts = {}) {
  const detection = detectPaper(frameImageData, opts);
  detection._detectScale = opts._detectScale || 1;
  return detection;
}

async function withTimeout(fn, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new DoodleError(ErrorCode.IMAGE_TIMEOUT, { details: `pipeline exceeded ${ms}ms` })), ms);
  });
  try {
    return await Promise.race([fn(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Release helper (spec §7.6): drop large buffers ASAP after use. */
export function releasePixels(...pixelsList) {
  for (const p of pixelsList) {
    if (!p) continue;
    if (p.data && p.data.fill) p.data.fill(0);
  }
}
