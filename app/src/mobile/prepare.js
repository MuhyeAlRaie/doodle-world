/**
 * Doodle World — on-phone drawing preparation (runs on the CHILD'S PHONE).
 *
 * photo → (EXIF-upright, bounded size) → [child's crop] → find the paper → perspective-correct →
 * remove the background → trim → WebP.  Nothing leaves the phone until the
 * child presses "Send"; only the finished transparent cut-out is uploaded.
 *
 * Reuses the same engines the screen used to run on webcam frames:
 * paperDetector + cornerRefiner + pipeline (homography, CIELAB flood-fill or
 * the optional neural model) + optimizer.
 */

import { detectPaper } from '../imaging/paperDetector.js';
import { refineQuad, scaleQuad } from '../imaging/cornerRefiner.js';
import { processCapture } from '../imaging/pipeline.js';
import { runRemoval } from '../imaging/removalEngine.js';
import { optimizeToWebp, fitWithin } from '../imaging/optimizer.js';
import { DoodleError, ErrorCode, logDiagnostic } from '../core/errors.js';

const LOW_RES_WIDTH = 240;
const WORK_SIDE = 1400;

/** Decode a photo File into an upright canvas no larger than maxSide. */
export async function decodeToCanvas(file, maxSide = 2400) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await loadViaImg(file); // older Safari: <img> honours EXIF orientation itself
  }
  const w0 = bitmap.width || bitmap.naturalWidth;
  const h0 = bitmap.height || bitmap.naturalHeight;
  const canvas = drawScaled(bitmap, w0, h0, maxSide);
  bitmap.close?.();
  return canvas;
}

function drawScaled(src, w0, h0, maxSide) {
  const k = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k));
  const h = Math.max(1, Math.round(h0 * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return canvas;
}

/**
 * Upright RGBA buffer no larger than maxSide.
 * `source` is a photo File/Blob, or an already-decoded (e.g. cropped) canvas.
 */
export async function decodePhoto(source, maxSide = 2400) {
  let canvas;
  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    canvas = Math.max(source.width, source.height) > maxSide ? drawScaled(source, source.width, source.height, maxSide) : source;
  } else {
    canvas = await decodeToCanvas(source, maxSide);
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, pixels: { data: img.data, width: canvas.width, height: canvas.height } };
}

/**
 * Suggested starting crop for the crop screen: the detected sheet of paper
 * (slightly padded), or the whole photo when no sheet is found.
 * @returns {{x:number,y:number,w:number,h:number}} normalised 0..1
 */
export function suggestCrop(canvas) {
  try {
    const low = lowRes(canvas);
    const det = detectPaper(low, { minPaperAreaRatio: 0.08, maxPaperAreaRatio: 0.985, minBlurVariance: 0 });
    if (det.present && det.corners) {
      const pts = Object.values(det.corners);
      const pad = 0.015;
      const x0 = Math.max(0, Math.min(...pts.map((p) => p.x)) / low.width - pad);
      const y0 = Math.max(0, Math.min(...pts.map((p) => p.y)) / low.height - pad);
      const x1 = Math.min(1, Math.max(...pts.map((p) => p.x)) / low.width + pad);
      const y1 = Math.min(1, Math.max(...pts.map((p) => p.y)) / low.height + pad);
      if (x1 - x0 > 0.1 && y1 - y0 > 0.1) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  } catch { /* fall through */ }
  return { x: 0, y: 0, w: 1, h: 1 };
}

function loadViaImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new DoodleError(ErrorCode.BG_REMOVAL_FAILED, { details: 'photo could not be decoded' })); };
    img.src = url;
  });
}

/** Low-res copy for paper detection (same scale the screen pipeline used). */
function lowRes(canvas) {
  const lw = LOW_RES_WIDTH;
  const lh = Math.max(1, Math.round(canvas.height * (lw / canvas.width)));
  const c = document.createElement('canvas');
  c.width = lw; c.height = lh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, lw, lh);
  const img = ctx.getImageData(0, 0, lw, lh);
  return { data: img.data, width: lw, height: lh };
}

/**
 * Full on-phone preparation.
 * @param {File|Blob|HTMLCanvasElement} file the photo (or the child's cropped region of it)
 * @param {{maxPhotoSide?:number, ml?:object, cropped?:boolean}} opts
 *   cropped: the child framed the drawing by hand — trust that frame and only
 *   use a detected sheet when it clearly fills most of the crop.
 * @returns {Promise<{blob:Blob, mime:string, width:number, height:number, lowQuality:boolean, usedWholePhoto:boolean, fgRatio:number}>}
 */
export async function prepareDrawing(file, { maxPhotoSide = 2400, ml = { engine: 'lab' }, cropped = false } = {}) {
  const { canvas, pixels: full } = await decodePhoto(file, maxPhotoSide);
  const low = lowRes(canvas);
  const scale = full.width / low.width;

  // Phone photos are usually close-ups: the sheet can fill almost the whole frame.
  let det = detectPaper(low, { minPaperAreaRatio: 0.08, maxPaperAreaRatio: 0.985, minBlurVariance: 0 });
  logDiagnostic('info', 'mobile', 'paper detection', { present: det.present, area: det.areaRatio ? Number(det.areaRatio.toFixed(3)) : null, cropped });
  // Inside a hand-made crop, a small "sheet" is usually a frame or box the child drew — ignore it.
  if (cropped && det.present && !(det.areaRatio >= 0.4)) det = { ...det, present: false };

  let result = null;
  let lowQuality = false;
  let usedWholePhoto = false;

  if (det.present && det.corners) {
    // Sub-pixel corner refinement on the full photo, then a hair inset to drop the paper edge.
    const refined = refineQuad(full, scaleQuad(det.corners, scale));
    if (refined.ok) {
      const q = refined.corners;
      const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4, cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
      const k = 0.992;
      const inset = Object.fromEntries(Object.entries(q).map(([key, p]) => [key, { x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k }]));
      det = { ...det, corners: scaleQuad(inset, 1 / scale) };
    }
    det = { ...det, _detectScale: scale };
    try {
      result = await processCapture(full, det, { ml, maxSide: WORK_SIDE });
    } catch (err) {
      if (err?.code === ErrorCode.BG_REMOVAL_LOW_QUALITY && err.result?.pixels) {
        result = await finish(err.result.pixels);
        lowQuality = true;
      } else if (err?.code !== ErrorCode.CROP_FAILED) {
        throw err;
      }
    }
  }

  if (!result) {
    // No clear sheet edges (photo cropped tightly, or a coloured paper): treat the whole photo as the paper.
    usedWholePhoto = !cropped;
    const paper = fitWithin(full, WORK_SIDE);
    const { result: br } = await runRemoval(paper, { ml });
    const fg = br.metrics.foregroundRatio;
    lowQuality = fg > (cropped ? 0.92 : 0.85);
    if (fg < 0.004) throw new DoodleError(ErrorCode.BG_REMOVAL_FAILED, { details: { fgRatio: fg } });
    result = await finish(br);
  }

  const fgRatio = result.metrics?.foregroundRatio ?? 0;
  if (fgRatio < 0.004) throw new DoodleError(ErrorCode.BG_REMOVAL_FAILED, { details: { fgRatio } });
  return {
    blob: result.blob,
    mime: result.mime,
    width: result.width,
    height: result.height,
    lowQuality,
    usedWholePhoto,
    cropped,
    fgRatio,
  };
}

async function finish(pixels) {
  const optimized = await optimizeToWebp(pixels, { maxDimension: 1024 });
  return { blob: optimized.blob, mime: optimized.mime, width: optimized.width, height: optimized.height, metrics: pixels.metrics };
}
