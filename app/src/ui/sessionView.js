/**
 * Doodle World — session view (client screen).
 * Full-screen 3D world + a large QR code children scan with a phone +
 * a small operator panel (connection status, character counter, clear, end).
 */

import { getConfig } from '../core/config.js';
import { bi, t, currentLang } from '../core/i18n.js';
import { on } from '../core/events.js';
import { session } from '../core/session.js';
import { el, icon, openModal, toast } from './components.js';
import { qrSvg } from './qr.js';
import { buildUploadUrl } from '../remote/protocol.js';
import { isRemoteConfigured } from '../remote/remote.js';

export function renderSessionView(app, { worldId, manifest, onExit }) {
  const cfg = getConfig();
  const offs = [];
  const track = (off) => offs.push(off);
  let worldName = manifest?.name || null;

  // — World canvas —
  const stage = el('div', { class: 'world-stage', id: 'world-stage', role: 'img', 'aria-label': t('a11y.worldCanvas') });
  const storySubtitle = el('div', { class: 'story-subtitle hidden', 'aria-live': 'polite' },
    el('strong', { class: 'story-subtitle-title' }, ''),
    el('span', { class: 'story-subtitle-text' }, '')
  );
  stage.appendChild(storySubtitle);

  // Tap/click a character → it bounces.
  stage.addEventListener('pointerdown', (e) => {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    session.characters?.bounceAt(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
  });

  // — QR card (what children see) —
  const qrBox = el('div', { class: 'qr-box', 'aria-label': t('a11y.qrCode') });
  const qrTitle = el('div', { class: 'qr-title' }, t('session.qrTitle'));
  const qrSteps = el('div', { class: 'qr-steps' }, t('session.qrSteps'));
  const qrWorld = el('div', { class: 'qr-world' });
  const qrCard = el('div', { class: 'qr-card' }, qrTitle, qrBox, qrSteps, qrWorld);

  const uploadUrl = () => buildUploadUrl({
    base: cfg.remote.publicBaseUrl || window.location.href,
    page: cfg.remote.uploadPage,
    screenId: session.screenId,
    worldId,
    lang: currentLang(),
    askName: cfg.experience.session?.askChildName !== false,
  });

  let demoLimitReached = false;

  async function drawQr() {
    qrBox.innerHTML = '';
    if (demoLimitReached) {
      qrBox.classList.add('qr-missing', 'qr-demo-limit');
      qrBox.appendChild(el('p', {}, t('demo.limitReached', { max: cfg.license.demo.maxDrawingsPerWorld })));
      return;
    }
    qrWorld.textContent = worldName ? bi(worldName) : '';
    if (!isRemoteConfigured(cfg.remote)) {
      qrBox.classList.add('qr-missing');
      qrBox.appendChild(el('p', {}, t('session.qrNotConfigured')));
      return;
    }
    qrBox.classList.remove('qr-missing');
    try {
      const url = uploadUrl();
      const svg = await qrSvg(url, { label: t('a11y.qrCode') });
      qrBox.appendChild(svg);
      qrBox.dataset.url = url;
    } catch (err) {
      qrBox.appendChild(el('p', {}, String(err?.message || err)));
    }
  }
  drawQr();

  // — Operator panel —
  const statusPill = el('div', { class: 'status-pill', id: 'status-pill', role: 'status' });
  const setStatus = (key, tone = 'busy') => {
    statusPill.className = `status-pill ${tone}`;
    statusPill.innerHTML = '';
    statusPill.appendChild(icon(tone === 'error' ? 'alert' : tone === 'success' ? 'check' : 'wifi', 16));
    statusPill.appendChild(el('span', {}, t(`remoteStatus.${key}`)));
  };
  setStatus(isRemoteConfigured(cfg.remote) ? 'connecting' : 'not-configured', isRemoteConfigured(cfg.remote) ? 'busy' : 'error');

  const charCounter = el('div', { class: 'char-counter', id: 'char-counter' });
  const setCount = (count) => {
    charCounter.innerHTML = '';
    charCounter.appendChild(icon('users', 16));
    charCounter.appendChild(el('span', {}, t('session.characterCount', { count, max: cfg.capacity.maxActiveCharacters })));
  };
  setCount(0);

  const confirm = (title, text, actionLabel, action) => {
    const modal = openModal({
      title,
      content: el('div', { class: 'confirm-body' },
        el('p', {}, text),
        el('div', { class: 'btn-row' },
          el('button', { class: 'btn btn-secondary', onclick: () => modal.close() }, t('common.cancel')),
          el('button', { class: 'btn btn-danger', onclick: () => { modal.close(); action(); } }, actionLabel)
        )
      ),
    });
  };

  // — Story Mode: role preview is recalculated whenever the active cast changes —
  const storyAr = currentLang() === 'ar';
  const storyText = storyAr
    ? { heading: 'قصة أبطال الجلسة', empty: 'أضف رسومات لتهيئة أبطال القصة.', start: 'ابدأ القصة', stop: 'إيقاف القصة', preparing: 'جارٍ تجهيز عالم القصة...', started: n => `بدأت القصة بمشاركة ${n} شخصية.`, done: 'انتهت القصة! أحسنتم يا أبطال.', hero: 'البطل', guide: 'رفاق', helper: 'مساعدون', explorer: 'مستكشفون', friend: 'أصدقاء' }
    : { heading: 'Session Story', empty: 'Add drawings to prepare the story cast.', start: 'Start story', stop: 'Stop story', preparing: 'Preparing the story world...', started: n => `The story has started with ${n} characters.`, done: 'The story is complete. Well done, heroes!', hero: 'Hero', guide: 'Guides', helper: 'Helpers', explorer: 'Explorers', friend: 'Friends' };
  const storySummary = el('div', { class: 'story-cast-summary' });
  const storyStatus = el('div', { class: 'story-status', role: 'status' }, storyText.empty);
  const storyBtn = el('button', { class: 'btn btn-primary', type: 'button' }, icon('book-open', 16), ` ${storyText.start}`);
  const stopStoryBtn = el('button', { class: 'btn btn-secondary btn-sm hidden', type: 'button' }, icon('pause', 15), ` ${storyText.stop}`);

  const paintStoryPreview = () => {
    const preview = session.previewStoryCast();
    const labels = [
      ['hero', storyText.hero], ['guide', storyText.guide], ['helper', storyText.helper],
      ['explorer', storyText.explorer], ['friend', storyText.friend],
    ].filter(([key]) => preview.counts[key] > 0);
    storySummary.innerHTML = '';
    storySummary.appendChild(el('strong', {}, (storyAr ? `توزيع الأدوار تلقائياً · ${preview.count} شخصية` : `Automatic role assignment · ${preview.count} characters`)));
    if (!labels.length) storySummary.appendChild(el('span', {}, 'لا توجد شخصيات بعد.'));
    else storySummary.appendChild(el('span', {}, labels.map(([key, label]) => `${label}: ${preview.counts[key]}`).join('  ·  ')));
    storyBtn.disabled = preview.count === 0 || !!session.story?.active;
    storyBtn.title = preview.count ? 'تشغيل قصة تضم جميع الشخصيات الحالية' : 'أضف رسمة واحدة على الأقل';
  };
  paintStoryPreview();

  storyBtn.addEventListener('click', async () => {
    if (storyBtn.disabled) return;
    storyBtn.disabled = true;
    storyStatus.textContent = storyText.preparing;
    try {
      await session.startStory({
        onSubtitle: ({ title, text }) => {
          storySubtitle.querySelector('.story-subtitle-title').textContent = title || '';
          storySubtitle.querySelector('.story-subtitle-text').textContent = text || '';
          storySubtitle.classList.toggle('hidden', !text);
        },
        onState: ({ state, count }) => {
          if (state === 'playing') {
            storyStatus.textContent = storyText.started(count);
            qrCard.classList.add('hidden');
            storyBtn.classList.add('hidden');
            stopStoryBtn.classList.remove('hidden');
          } else if (state === 'completed') {
            storyStatus.textContent = storyText.done;
          } else if (state === 'stopped') {
            storyBtn.classList.remove('hidden');
            stopStoryBtn.classList.add('hidden');
            qrCard.classList.remove('hidden');
            storySubtitle.classList.add('hidden');
            paintStoryPreview();
          }
        },
      });
    } catch (err) {
      storyStatus.textContent = err?.message || 'تعذر بدء القصة.';
      storyBtn.classList.remove('hidden');
      stopStoryBtn.classList.add('hidden');
      paintStoryPreview();
    }
  });
  stopStoryBtn.addEventListener('click', () => session.stopStory());

  const clearBtn = el('button', {
    class: 'btn btn-secondary btn-sm',
    onclick: () => confirm(t('session.clearWorld'), t('session.confirmClear'), t('session.clearWorld'), async () => {
      await session.clearWorld();
      toast(t('session.worldCleared'), { type: 'success' });
    }),
  }, icon('trash', 15), t('session.clearWorld'));

  const endBtn = el('button', {
    class: 'btn btn-danger btn-sm',
    onclick: () => confirm(t('session.endSession'), t('session.confirmEnd'), t('session.endSession'), onExit),
  }, icon('stop', 15), t('session.endSession'));

  const panel = el('aside', { class: 'session-panel collapsed' },
    el('div', { class: 'panel-card' },
      el('div', { class: 'panel-label' }, t('session.controlPanel')),
      statusPill,
      charCounter,
      el('section', { class: 'story-control' },
        el('div', { class: 'panel-label' }, storyText.heading),
        storySummary, storyStatus
      ),
      el('div', { class: 'btn-col' }, clearBtn, endBtn)
    )
  );

  // — Toolbar —
  document.body.classList.add('in-session');
  const fsBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('world', 15), el('span', {}, t('session.fullscreen')));
  const panelBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('settings', 15), el('span', {}, t('session.showPanel')));
  const qrBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('phone', 15), el('span', {}, t('session.hideQr')));
  const toolbar = el('div', { class: 'session-toolbar' }, qrBtn, storyBtn, stopStoryBtn, panelBtn, fsBtn);

  // — Demo badge (time left + drawings used) —
  let demoBadge = null;
  if (cfg.license?.plan === 'demo' && cfg.license.demo) {
    const timeEl = el('strong', {}, '');
    const countEl = el('span', {}, '');
    demoBadge = el('div', { class: 'demo-badge', role: 'status' }, icon('zap', 15), el('span', {}, t('demo.badge')), timeEl, countEl);
    let endsAt = Date.now() + cfg.license.demo.sessionMinutes * 60000;
    let count = 0;
    const max = cfg.license.demo.maxDrawingsPerWorld;
    const paint = () => {
      const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      timeEl.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      countEl.textContent = t('demo.drawingsUsed', { count, max });
      demoBadge.classList.toggle('ending', left <= 60);
    };
    paint();
    const tick = setInterval(paint, 1000);
    track(() => clearInterval(tick));
    track(on('demo:started', (d) => { endsAt = d.endsAt; count = d.count; paint(); }));
    track(on('demo:count', (d) => { count = d.count; paint(); }));
    track(on('demo:limit', () => {
      if (!demoLimitReached) { demoLimitReached = true; drawQr(); toast(t('demo.limitReached', { max }), { type: 'warn' }); }
    }));
  }

  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const enterFs = () => {
    const root = document.documentElement;
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!req) return;
    try { Promise.resolve(req.call(root)).catch(() => {}); } catch { /* not allowed */ }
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
  qrBtn.addEventListener('click', () => {
    const hidden = qrCard.classList.toggle('hidden');
    qrBtn.querySelector('span').textContent = hidden ? t('session.showQr') : t('session.hideQr');
  });

  app.appendChild(el('div', { class: 'session-layout' }, stage, qrCard, toolbar, panel, demoBadge));
  enterFs();
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));

  // — Live updates —
  const tones = { live: 'success', polling: 'success', connecting: 'busy', error: 'error', off: 'busy', 'not-configured': 'error' };
  track(on('remote:status', ({ state }) => setStatus(state, tones[state] || 'busy')));
  track(on('remote:receiving', () => { setStatus('receiving', 'busy'); qrCard.classList.add('pulse'); }));
  track(on('remote:added', ({ name }) => {
    setStatus('added', 'success');
    qrCard.classList.remove('pulse');
    toast(name ? t('session.arrived', { name }) : t('session.arrivedNoName'), { type: 'success' });
    setTimeout(() => { if (session.inbox) setStatus(session.inbox.state, tones[session.inbox.state] || 'busy'); }, 2500);
  }));
  track(on('remote:rejected', () => { qrCard.classList.remove('pulse'); setStatus('rejected', 'error'); }));
  track(on('characters:changed', ({ count }) => { setCount(count); paintStoryPreview(); }));
  track(on('session:restored', ({ count }) => toast(t('session.restored', { count }), { type: 'info' })));
  track(on('session:started', ({ worldName: wn }) => { worldName = wn; qrWorld.textContent = bi(wn); }));
  track(on('remote:screenChanged', () => drawQr()));
  track(on('i18n:changed', () => drawQr()));

  const restorePage = () => {
    document.body.classList.remove('in-session');
    exitFs();
  };
  track(on('session:ended', () => { offs.forEach((off) => off()); restorePage(); }));

  return {
    cleanup: () => { offs.forEach((off) => off()); restorePage(); },
  };
}
