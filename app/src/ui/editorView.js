/**
 * Doodle World — manual editor modal (spec §7.3).
 * Crop / rotate / eraser / restore / undo / redo / reset / auto reprocess /
 * apply. Optional path only — the default experience stays fully automatic.
 */

import { session } from '../core/session.js';
import { t } from '../core/i18n.js';
import { el, icon, openModal } from './components.js';

export function openEditor({ onApply, onClose } = {}) {
  const editor = session.editor;
  if (!editor.current) return;

  let mode = 'erase';
  let brushSize = 26;
  let cropMode = false;
  let cropStart = null;
  let cropRect = null;
  let mapping = null;

  const canvas = el('canvas', { class: 'editor-canvas' });

  const tools = el('div', { class: 'editor-tools' });

  function redraw() {
    const rect = canvas.parentElement.getBoundingClientRect();
    if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
      canvas.width = Math.floor(rect.width);
      canvas.height = Math.floor(rect.height);
    }
    mapping = editor.renderTo(canvas.getContext('2d'), canvas.width, canvas.height);
    if (cropRect) {
      const ctx = canvas.getContext('2d');
      ctx.strokeStyle = '#FFC93C';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      const { offsetX, offsetY, w, h } = mapping;
      ctx.strokeRect(offsetX + cropRect.x0 * w, offsetY + cropRect.y0 * h, (cropRect.x1 - cropRect.x0) * w, (cropRect.y1 - cropRect.y0) * h);
      ctx.setLineDash([]);
    }
  }

  function setMode(m) {
    mode = m;
    cropMode = m === 'crop';
    tools.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
    canvas.style.cursor = cropMode ? 'crosshair' : mode === 'crop' ? 'crosshair' : 'cell';
  }

  const toolDefs = [
    { mode: 'erase', icon: 'eraser', label: t('editor.eraser') },
    { mode: 'restore', icon: 'brush', label: t('editor.restore') },
    { mode: 'crop', icon: 'crop', label: t('editor.crop') },
    { action: 'rotate', icon: 'rotate', label: t('editor.rotate') },
    { action: 'undo', icon: 'undo', label: t('editor.undo') },
    { action: 'redo', icon: 'redo', label: t('editor.redo') },
    { action: 'reset', icon: 'refresh', label: t('editor.reset') },
  ];
  for (const td of toolDefs) {
    const btn = el('button', {
      class: `tool-btn${td.mode ? ` tool-${td.mode}` : ''}`,
      'data-mode': td.mode || '',
      title: td.label,
      'aria-label': td.label,
    }, icon(td.icon, 18));
    btn.addEventListener('click', () => {
      if (td.mode) { setMode(td.mode); return; }
      switch (td.action) {
        case 'rotate': editor.rotate90(1); cropRect = null; redraw(); break;
        case 'undo': editor.undo(); cropRect = null; redraw(); break;
        case 'redo': editor.redo(); cropRect = null; redraw(); break;
        case 'reset': editor.reset(); cropRect = null; redraw(); break;
      }
    });
    tools.appendChild(btn);
  }

  const brushRow = el('div', { class: 'brush-row' },
    el('label', { class: 'settings-label' }, t('editor.brushSize')),
    (() => {
      const v = el('span', { class: 'slider-value' }, String(brushSize));
      const s = el('input', { type: 'range', min: 8, max: 80, value: brushSize, class: 'slider' });
      s.addEventListener('input', () => { brushSize = Number(s.value); v.textContent = String(brushSize); });
      return el('div', { class: 'slider-row' }, s, v);
    })()
  );

  const toImageCoords = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (!mapping) return null;
    const { offsetX, offsetY, w, h } = mapping;
    return {
      x: (x - offsetX) / w * editor.current.width,
      y: (y - offsetY) / h * editor.current.height,
      nx: (x - offsetX) / w,
      ny: (y - offsetY) / h,
    };
  };

  let painting = false;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const p = toImageCoords(e);
    if (!p) return;
    if (cropMode) {
      cropStart = { nx: p.nx, ny: p.ny };
      cropRect = { x0: p.nx, y0: p.ny, x1: p.nx, y1: p.ny };
      redraw();
      return;
    }
    painting = true;
    editor.brush(p.x, p.y, brushSize, mode);
    redraw();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = toImageCoords(e);
    if (!p) return;
    if (painting) {
      editor.brush(p.x, p.y, brushSize, mode);
      redraw();
    } else if (cropMode && cropStart) {
      cropRect = { x0: cropStart.nx, y0: cropStart.ny, x1: p.nx, y1: p.ny };
      redraw();
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    painting = false;
    if (cropMode && cropStart) {
      const p = toImageCoords(e);
      if (p) cropRect = { x0: cropStart.nx, y0: cropStart.ny, x1: p.nx, y1: p.ny };
      cropStart = null;
    }
  });

  const autoBtn = el('button', { class: 'btn btn-secondary btn-sm' }, icon('zap', 15), t('captureStatus.removingBg'));
  autoBtn.addEventListener('click', () => {
    editor.autoRemoveBackground();
    redraw();
  });

  const applyBtn = el('button', { class: 'btn btn-primary' }, icon('check', 16), t('editor.applyAdd'));
  const applyHandler = async () => {
    if (cropRect) {
      const { x0, y0, x1, y1 } = cropRect;
      const nx0 = Math.min(x0, x1), ny0 = Math.min(y0, y1), nx1 = Math.max(x0, x1), ny1 = Math.max(y0, y1);
      editor.crop(nx0, ny0, nx1, ny1);
      cropRect = null;
    }
    applyBtn.disabled = true;
    try {
      await onApply?.();
      modal.close();
    } finally {
      applyBtn.disabled = false;
    }
  };
  applyBtn.addEventListener('click', applyHandler);

  const body = el('div', { class: 'editor-body' },
    el('p', { class: 'editor-hint' }, t('editor.hint')),
    el('div', { class: 'editor-stage' }, canvas),
    tools,
    brushRow,
    el('div', { class: 'btn-row editor-actions' },
      autoBtn,
      el('span', { class: 'flex-fill' }),
      applyBtn
    )
  );

  const modal = openModal({ title: t('editor.title'), content: body, wide: true, onClose });
  requestAnimationFrame(redraw);
  window.addEventListener('resize', redraw);
  const origClose = modal.close;
  modal.close = () => { window.removeEventListener('resize', redraw); origClose(); };
  return modal;
}
