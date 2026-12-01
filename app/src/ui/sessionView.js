/**
 * Doodle World — session view (spec §5, §6, §8.4).
 * Live 3D world + camera panel with detection overlay + bilingual status
 * pipeline + name entry + manual capture fallback + end session.
 */

import { getConfig } from '../core/config.js';
import { bi, t, currentLang } from '../core/i18n.js';
import { on } from '../core/events.js';
import { session } from '../core/session.js';
import { el, icon, openModal } from './components.js';
import { openEditor } from './editorView.js';

const STATUS_KEYS = [
  'waiting', 'detected', 'stabilizing', 'capturing', 'cropping', 'straightening',
  'removingBg', 'optimizing', 'creating', 'adding', 'added', 'readyNext', 'error',
];

export function renderSessionView(app, { worldId, manifest, settings, onExit }) {
  const cfg = getConfig();
  const offs = [];
  const track = (off) => offs.push(off);

  // — Layout skeleton —
  const stage = el('div', { class: 'world-stage', id: 'world-stage', role: 'img', 'aria-label': t('a11y.worldCanvas') });
  const overlay = el('canvas', { class: 'camera-overlay', width: 240, height: 180, 'aria-hidden': 'true' });
  const video = el('video', { class: 'camera-preview', autoplay: '', playsinline: '', muted: '', 'aria-label': t('a11y.cameraPreview') });
  session.camera.attachVideo(video);
  // The preview frame takes the stream's real aspect (4:3 phone-style, or 16:9 webcams)
  // so what the operator sees is exactly what gets captured.
  video.addEventListener('loadedmetadata', () => {
    if (video.videoWidth && video.videoHeight) video.parentElement?.style.setProperty('aspect-ratio', `${video.videoWidth} / ${video.videoHeight}`);
  });

  const statusPill = el('div', { class: 'status-pill', id: 'status-pill', role: 'status' },
    icon('camera', 16), el('span', {}, t('captureStatus.waiting'))
  );

  const nameInput = el('input', {
    class: 'input name-input',
    placeholder: t('session.namePlaceholder'),
    maxlength: cfg.experience.session?.nameMaxLength || 24,
    'aria-label': t('session.enterName'),
  });
  const nameBtn = el('button', { class: 'btn btn-primary btn-sm' }, t('session.confirmName'));
  const nameWrap = el('div', { class: 'name-wrap' },
    el('label', { class: 'panel-label' }, t('session.enterName')),
    el('div', { class: 'name-row' }, nameInput, nameBtn),
    el('p', { class: 'name-note' }, t('session.nameNote'))
  );

  const nameBar = el('div', { class: 'panel-card name-card' },
    nameWrap,
    el('button', {
      class: 'btn btn-ghost btn-sm',
      onclick: () => { nameInput.value = ''; nameWrap.classList.add('hidden'); session.setChildName(null); },
    }, t('session.skipName'))
  );
  if (!cfg.experience.session?.askChildName || (settings.experience.askChildName === false)) nameBar.classList.add('hidden');

  const manualBtn = el('button', {
    class: 'btn btn-secondary btn-sm',
    onclick: () => session.manualCapture(),
  }, icon('camera', 15), t('session.manualCapture'));

  const endBtn = el('button', {
    class: 'btn btn-danger btn-sm',
    onclick: () => {
      const modal = openModal({
        title: t('session.endSession'),
        content: el('div', { class: 'confirm-body' },
          el('p', {}, t('session.confirmEnd')),
          el('div', { class: 'btn-row' },
            el('button', { class: 'btn btn-secondary', onclick: () => modal.close() }, t('common.cancel')),
            el('button', { class: 'btn btn-danger', onclick: () => { modal.close(); onExit(); } }, t('session.endSession'))
          )
        ),
      });
    },
  }, icon('stop', 15), t('session.endSession'));

  const charCounter = el('div', { class: 'char-counter', id: 'char-counter' });

  const panel = el('aside', { class: 'session-panel' },
    el('div', { class: 'panel-card' },
      el('div', { class: 'panel-label' }, `${t('session.cameraPanel')} — ${bi(manifest?.name || { en: worldId })}`),
      el('div', { class: 'camera-frame' }, video, overlay),
      statusPill,
      el('div', { class: 'panel-label status-hint' }, t('session.drawHint'))
    ),
    nameBar,
    el('div', { class: 'panel-card actions-card' },
      charCounter,
      el('div', { class: 'btn-col' }, manualBtn, endBtn)
    )
  );

  // — Full-screen world: panel floats over the canvas and can be hidden —
  document.body.classList.add('in-session');
  const fsBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('world', 15), el('span', {}, t('session.fullscreen')));
  const panelBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('camera', 15), el('span', {}, t('session.hidePanel')));
  const toolbar = el('div', { class: 'session-toolbar' }, panelBtn, fsBtn);

  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const enterFs = () => {
    const root = document.documentElement;
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!req) return;
    try { Promise.resolve(req.call(root)).catch(() => {}); } catch { /* not allowed — layout is still full-viewport */ }
  };
  const exitFs = () => {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (!exit || !isFs()) return;
    try { Promise.resolve(exit.call(document)).catch(() => {}); } catch { /* ignore */ }
  };
  const syncFsLabel = () => {
    fsBtn.querySelector('span').textContent = isFs() ? t('session.exitFullscreen') : t('session.fullscreen');
    window.dispatchEvent(new Event('resize'));
  };
  fsBtn.addEventListener('click', () => (isFs() ? exitFs() : enterFs()));
  document.addEventListener('fullscreenchange', syncFsLabel);
  document.addEventListener('webkitfullscreenchange', syncFsLabel);
  track(() => {
    document.removeEventListener('fullscreenchange', syncFsLabel);
    document.removeEventListener('webkitfullscreenchange', syncFsLabel);
  });

  panelBtn.addEventListener('click', () => {
    const collapsed = panel.classList.toggle('collapsed');
    panelBtn.querySelector('span').textContent = collapsed ? t('session.showPanel') : t('session.hidePanel');
  });

  app.appendChild(el('div', { class: 'session-layout' }, stage, toolbar, panel));
  // Start click is a user gesture → go full screen right away (best effort).
  enterFs();
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));

  // — Name entry —
  const submitName = () => {
    session.setChildName(nameInput.value);
    if (nameInput.value.trim()) {
      nameWrap.classList.add('confirmed');
      nameBtn.textContent = t('common.confirm') + ' ✓';
    }
    nameInput.focus();
  };
  nameBtn.addEventListener('click', submitName);
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitName(); });
  track(on('capture:consumedName', () => {
    nameInput.value = '';
    nameBtn.textContent = t('session.confirmName');
    nameWrap.classList.remove('confirmed');
  }));

  // — Status pipeline —
  track(on('capture:status', ({ key }) => {
    statusPill.innerHTML = '';
    const tone = key === 'error' ? 'error' : key === 'readyNext' ? 'success' : 'busy';
    statusPill.className = `status-pill ${tone}`;
    statusPill.appendChild(icon(key === 'error' ? 'alert' : key === 'readyNext' ? 'check' : 'camera', 16));
    statusPill.appendChild(el('span', {}, t(`captureStatus.${key}`)));
    if (key === 'detected') {} // hint text stays
  }));

  // — Character counter —
  track(on('characters:changed', ({ count, max }) => {
    charCounter.innerHTML = '';
    charCounter.appendChild(icon('users', 16));
    charCounter.appendChild(el('span', {}, t('session.characterCount', { count, max })));
  }));
  charCounter.appendChild(icon('users', 16));
  charCounter.appendChild(el('span', {}, t('session.characterCount', { count: 0, max: cfg.capacity.maxActiveCharacters })));

  // — Detection overlay drawing —
  track(on('camera:detection', ({ detection, lowResSize }) => {
    // Overlay coordinates are the low-res detection frame's, whatever its aspect ratio.
    if (lowResSize && (overlay.width !== lowResSize[0] || overlay.height !== lowResSize[1])) {
      overlay.width = lowResSize[0]; overlay.height = lowResSize[1];
    }
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!detection?.present || !detection.corners) return;
    const { tl, tr, br, bl } = detection.corners;
    const coasting = !!detection.coasting;
    // The tracked paper outline (follows rotation/perspective, steady while the paper is still).
    ctx.lineWidth = 2;
    ctx.strokeStyle = coasting ? 'rgba(255, 201, 60, 0.55)' : '#FFC93C';
    ctx.setLineDash(coasting ? [3, 5] : []);
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y); ctx.lineTo(tr.x, tr.y); ctx.lineTo(br.x, br.y); ctx.lineTo(bl.x, bl.y); ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = coasting ? 'rgba(46, 196, 182, 0.55)' : '#2EC4B6';
    for (const c of [tl, tr, br, bl]) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }));

  // — Editor offer on low-quality automatic results —
  track(on('editor:offer', ({ preloaded, review }) => {
    if (!session.prepareEditorSource(!!preloaded || !!review)) return;
    let applied = false;
    openEditor({
      onApply: async () => {
        try {
          await session.addFromEditedImage();
          applied = true;
        } catch { /* surfaced via app:error */ }
      },
      onClose: () => { if (review && !applied) session.cancelReview(); },
    });
  }));

  // — Camera errors surface globally; keep panel informative —
  track(on('camera:disconnected', () => {
    statusPill.className = 'status-pill error';
    statusPill.innerHTML = '';
    statusPill.appendChild(icon('alert', 16));
    statusPill.appendChild(el('span', {}, t('errors.CAMERA_DISCONNECTED.title')));
  }));

  track(on('session:started', ({ worldName }) => {
    const label = panel.querySelector('.panel-label');
    if (label && worldName) label.textContent = `${t('session.cameraPanel')} — ${bi(worldName)}`;
  }));

  const restorePage = () => {
    document.body.classList.remove('in-session');
    exitFs();
  };
  track(on('session:ended', () => { offs.forEach((off) => off()); restorePage(); }));

  return {
    cleanup: () => { offs.forEach((off) => off()); restorePage(); },
  };
}
