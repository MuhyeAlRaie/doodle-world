/**
 * Doodle World — touch crop box for the phone upload page.
 *
 * Shows the photo with a draggable frame (move it, or drag any corner/edge)
 * so the child can tightly mark the drawing before background removal.
 * The rectangle is kept NORMALISED (0..1 of the photo) so it survives
 * re-renders, language switches and any display size.
 */

import { el } from '../ui/components.js';

const MIN_SIDE = 0.06;          // smallest crop: 6% of the photo side
const PREVIEW_MAX_SIDE = 1100;  // on-screen copy (keeps dragging smooth on old phones)
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export const FULL_RECT = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function isFullRect(r) {
  return !r || (r.x <= 0.005 && r.y <= 0.005 && r.w >= 0.99 && r.h >= 0.99);
}

/** Copy the chosen region of `source` into a new canvas (full resolution). */
export function cropCanvas(source, rect) {
  if (isFullRect(rect)) return source;
  const W = source.width, H = source.height;
  const sx = Math.round(clamp(rect.x, 0, 1) * W);
  const sy = Math.round(clamp(rect.y, 0, 1) * H);
  const sw = Math.max(1, Math.min(W - sx, Math.round(rect.w * W)));
  const sh = Math.max(1, Math.min(H - sy, Math.round(rect.h * H)));
  const out = document.createElement('canvas');
  out.width = sw; out.height = sh;
  out.getContext('2d').drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

function previewOf(source) {
  const k = Math.min(1, PREVIEW_MAX_SIDE / Math.max(source.width, source.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(source.width * k));
  c.height = Math.max(1, Math.round(source.height * k));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

/**
 * @param {HTMLCanvasElement} source the upright photo
 * @param {{rect?:{x:number,y:number,w:number,h:number}, onChange?:(r:object)=>void}} opts
 */
export function createCropper(source, { rect = FULL_RECT, onChange = null } = {}) {
  let r = { ...rect };
  const preview = previewOf(source);
  preview.className = 'm-crop-img';

  const box = el('div', { class: 'm-crop-box', dataset: { h: 'move' } },
    el('span', { class: 'm-crop-grid', 'aria-hidden': 'true' }),
    ...HANDLES.map((h) => el('span', { class: `m-crop-h h-${h}`, dataset: { h } })),
  );
  const frame = el('div', { class: 'm-crop-frame' }, preview, box);
  // Fit any photo shape (portrait, landscape, panorama, screenshot) inside the stage:
  // as wide as possible, but never taller than 52% of the screen. The crop box is
  // positioned in % of this frame, so the frame must match the photo exactly.
  const ratio = preview.width / preview.height;
  frame.style.aspectRatio = `${preview.width} / ${preview.height}`;
  const k = ratio.toFixed(4);
  frame.style.width = `min(100%, calc(52vh * ${k}))`;
  if (globalThis.CSS?.supports?.('height', '1dvh')) frame.style.width = `min(100%, calc(52dvh * ${k}))`;
  const stage = el('div', { class: 'm-crop-stage' }, frame);

  const paint = () => {
    box.style.left = `${r.x * 100}%`;
    box.style.top = `${r.y * 100}%`;
    box.style.width = `${r.w * 100}%`;
    box.style.height = `${r.h * 100}%`;
  };

  let drag = null;
  frame.addEventListener('pointerdown', (e) => {
    const h = e.target.closest?.('[data-h]')?.dataset.h;
    if (!h) return;
    e.preventDefault();
    const b = frame.getBoundingClientRect();
    drag = { id: e.pointerId, h, sx: e.clientX, sy: e.clientY, r0: { ...r }, bw: b.width || 1, bh: b.height || 1 };
    try { frame.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    box.classList.add('dragging');
  });

  frame.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const dx = (e.clientX - drag.sx) / drag.bw;
    const dy = (e.clientY - drag.sy) / drag.bh;
    const { h, r0 } = drag;
    if (h === 'move') {
      r = { ...r0, x: clamp(r0.x + dx, 0, 1 - r0.w), y: clamp(r0.y + dy, 0, 1 - r0.h) };
    } else {
      let x0 = r0.x, y0 = r0.y, x1 = r0.x + r0.w, y1 = r0.y + r0.h;
      if (h.includes('w')) x0 = clamp(x0 + dx, 0, x1 - MIN_SIDE);
      if (h.includes('e')) x1 = clamp(x1 + dx, x0 + MIN_SIDE, 1);
      if (h.includes('n')) y0 = clamp(y0 + dy, 0, y1 - MIN_SIDE);
      if (h.includes('s')) y1 = clamp(y1 + dy, y0 + MIN_SIDE, 1);
      r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    paint();
  });

  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    box.classList.remove('dragging');
    onChange?.({ ...r });
  };
  frame.addEventListener('pointerup', end);
  frame.addEventListener('pointercancel', end);

  paint();
  return {
    node: stage,
    getRect: () => ({ ...r }),
    setRect(next) { r = { ...next }; paint(); onChange?.({ ...r }); },
  };
}
