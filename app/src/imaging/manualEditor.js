/**
 * Doodle World — manual editing fallback engine (spec §7.3).
 * Optional cleanup editor: rotate, crop, eraser, restore, undo/redo, reset.
 * The default experience stays automatic — the editor only opens when the
 * operator chooses it or the pipeline flags a low-quality result.
 *
 * Canvas engine only; DOM wiring lives in ui/editorView.js.
 */

import { removeBackground } from './backgroundRemoval.js';
import { alphaBBox } from './optimizer.js';
import { rotatePixels } from './homography.js';
import { wandSelect, applyWand } from './magicWand.js';
import { runRemoval } from './removalEngine.js';

export class ManualEditor {
  constructor() {
    this.original = null;   // {data,width,height} cropped paper (opaque)
    this.stack = [];        // undo stack of alpha masks + transforms
    this.redoStack = [];
    this.current = null;    // working buffer {data,width,height}
    this.viewRotation = 0;
  }

  /** Load the editor source (full captured frame is cropped/rotated upstream). */
  load(pixels) {
    this.original = pixels;
    this.current = { data: new Uint8ClampedArray(pixels.data), width: pixels.width, height: pixels.height };
    this.stack = [];
    this.redoStack = [];
  }

  reset() {
    if (!this.original) return;
    this.current = { data: new Uint8ClampedArray(this.original.data), width: this.original.width, height: this.original.height };
    this.stack = [];
    this.redoStack = [];
  }

  _pushUndo() {
    this.stack.push({ data: new Uint8ClampedArray(this.current.data), width: this.current.width, height: this.current.height });
    if (this.stack.length > 12) this.stack.shift();
    this.redoStack = [];
  }

  undo() {
    const prev = this.stack.pop();
    if (!prev) return false;
    this.redoStack.push(this.current);
    this.current = prev;
    return true;
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.stack.push(this.current);
    this.current = next;
    return true;
  }

  /** Rotate the working image 90° (clockwise when dir=1). */
  rotate90(dir = 1) {
    this._pushUndo();
    const { data, width, height } = this.current;
    const out = new Uint8ClampedArray(data.length);
    const ow = height, oh = width;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const src = (y * width + x) * 4;
        let nx, ny;
        if (dir === 1) { nx = height - 1 - y; ny = x; }
        else { nx = y; ny = width - 1 - x; }
        const dstIdx = (ny * ow + nx) * 4;
        out[dstIdx] = data[src];
        out[dstIdx + 1] = data[src + 1];
        out[dstIdx + 2] = data[src + 2];
        out[dstIdx + 3] = data[src + 3];
      }
    }
    this.current = { data: out, width: ow, height: oh };
    return this.current;
  }

  /** Erase (mode='erase') or restore (mode='restore') a circular brush area. */
  brush(x, y, radius, mode = 'erase') {
    this._pushUndo();
    const { data, width, height } = this.current;
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(x - radius)), x1 = Math.min(width - 1, Math.ceil(x + radius));
    const y0 = Math.max(0, Math.floor(y - radius)), y1 = Math.min(height - 1, Math.ceil(y + radius));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dx = px - x, dy = py - y;
        const soft = Math.max(0, 1 - (dx * dx + dy * dy) / r2);
        if (soft <= 0) continue;
        const i = (py * width + px) * 4;
        if (mode === 'erase') {
          data[i + 3] = Math.round(data[i + 3] * (1 - soft));
        } else {
          // Restore: bring alpha back up toward fully opaque for paper pixels.
          data[i + 3] = Math.round(Math.min(255, data[i + 3] + soft * 255));
        }
      }
    }
    return this.current;
  }

  /**
   * Magic Wand: click a pixel, select similar colour (CIELAB), then remove /
   * restore it or keep only it. Returns the number of pixels changed.
   * @param {{tolerance?:number,contiguous?:boolean,action?:'remove'|'restore'|'keep'}} opts
   */
  magicWand(x, y, opts = {}) {
    const selection = wandSelect(this.current, x, y, opts);
    if (!selection || selection.count === 0) return 0;
    this._pushUndo();
    return applyWand(this.current, selection, opts.action || 'remove');
  }

  /** Rectangular crop (normalized 0..1 coords). */
  crop(x0, y0, x1, y1) {
    this._pushUndo();
    const { data, width, height } = this.current;
    const sx = Math.max(0, Math.floor(x0 * width));
    const sy = Math.max(0, Math.floor(y0 * height));
    const ex = Math.min(width, Math.ceil(x1 * width));
    const ey = Math.min(height, Math.ceil(y1 * height));
    const w = Math.max(1, ex - sx), h = Math.max(1, ey - sy);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      const srcStart = ((sy + row) * width + sx) * 4;
      out.set(data.subarray(srcStart, srcStart + w * 4), row * w * 4);
    }
    this.current = { data: out, width: w, height: h };
    return this.current;
  }

  /**
   * Re-run automatic background removal on the (possibly edited) paper.
   * Used when the editor is opened because the automatic pass failed.
   */
  autoRemoveBackground(opts = {}) {
    this._pushUndo();
    const result = removeBackground(this.current, opts);
    this.current = { data: result.data, width: result.width, height: result.height };
    return { ...this.current, metrics: result.metrics };
  }

  /**
   * Same as autoRemoveBackground but uses the configured engine (neural model
   * when vendored, CIELAB flood-fill otherwise). Async.
   */
  async autoRemoveBackgroundSmart(cfg = {}) {
    const { result, engine } = await runRemoval(this.current, cfg);
    this._pushUndo();
    this.current = { data: result.data, width: result.width, height: result.height };
    return { ...this.current, metrics: result.metrics, engine };
  }

  /** Final output for the pipeline: trimmed transparent buffer. */
  exportTrimmed() {
    const bbox = alphaBBox(this.current.data, this.current.width, this.current.height);
    if (!bbox) return this.current;
    const pad = Math.max(6, Math.round(Math.min(bbox.w, bbox.h) * 0.02));
    const x = Math.max(0, bbox.x - pad), y = Math.max(0, bbox.y - pad);
    const w = Math.min(this.current.width - x, bbox.w + pad * 2);
    const h = Math.min(this.current.height - y, bbox.h + pad * 2);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      const srcStart = ((y + row) * this.current.width + x) * 4;
      out.set(this.current.data.subarray(srcStart, srcStart + w * 4), row * w * 4);
    }
    return { data: out, width: w, height: h };
  }

  /** Draw the current buffer to a 2D context (scaled to fit). */
  renderTo(ctx, viewW, viewH) {
    if (!this.current) return;
    const tmp = getScratch(this.current.width, this.current.height);
    tmp.ctx.putImageData(new ImageData(this.current.data, this.current.width, this.current.height), 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);
    const scale = Math.min(viewW / this.current.width, viewH / this.current.height);
    const w = this.current.width * scale, h = this.current.height * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp.canvas, (viewW - w) / 2, (viewH - h) / 2, w, h);
    return { scale, offsetX: (viewW - w) / 2, offsetY: (viewH - h) / 2, w, h };
  }
}

let scratch = null;
function getScratch(w, h) {
  if (!scratch) scratch = document.createElement('canvas');
  scratch.width = w; scratch.height = h;
  return { canvas: scratch, ctx: scratch.getContext('2d') };
}
