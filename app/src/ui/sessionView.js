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
import { audio } from '../core/audio.js';
import { qrSvg } from './qr.js';
import { buildUploadUrl } from '../remote/protocol.js';
import { isRemoteConfigured } from '../remote/remote.js';
import { loadStoryIndex } from '../story/storyLoader.js';
import { storyForWorld } from '../story/storyFormat.js';
import { thumb } from '../story/storyUI.js';
import { loadVoices, voicesFor, savedVoiceName, saveVoiceName } from '../story/narrator.js';

export function renderSessionView(app, { worldId, manifest, onExit }) {
  const cfg = getConfig();
  const offs = [];
  const track = (off) => offs.push(off);
  let worldName = manifest?.name || null;

  // — World canvas —
  const stage = el('div', { class: 'world-stage', id: 'world-stage', role: 'img', 'aria-label': t('a11y.worldCanvas') });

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

  // — Story Mode: one button plays a narrated story starring the drawings in the world —
  const storyCfg = cfg.experience.story || {};
  const storyEnabled = storyCfg.enabled !== false;
  const minStory = Math.max(1, storyCfg.minCharacters || 1);
  let charCount = 0;
  const storyLabel = el('span', {}, '');
  const storyBtn = el('button', { class: 'btn btn-story', type: 'button', id: 'story-start' }, icon('play', 18), storyLabel);
  const storySelect = el('select', { class: 'input input-sm', id: 'story-select', 'aria-label': t('story.chooseStory') },
    el('option', { value: 'auto' }, t('story.auto')));
  // Stories come from app/stories/index.json — a new story folder appears here automatically.
  loadStoryIndex().then((list) => {
    for (const s of list) storySelect.appendChild(el('option', { value: s.id }, bi(s.title)));
  }).catch((err) => console.warn('[story] index', err));
  const voiceSelect = el('select', { class: 'input input-sm', id: 'story-voice', 'aria-label': t('story.voice') });
  const paintVoices = async () => {
    const lang = currentLang();
    const list = voicesFor(await loadVoices(), lang);
    voiceSelect.innerHTML = '';
    voiceSelect.appendChild(el('option', { value: '' }, list.length ? t('story.voiceAuto') : t('story.noVoice')));
    for (const v of list) voiceSelect.appendChild(el('option', { value: v.name }, v.name));
    voiceSelect.value = savedVoiceName(lang) || '';
  };
  voiceSelect.addEventListener('change', () => saveVoiceName(currentLang(), voiceSelect.value || null));
  const paintStoryBtn = () => {
    const playing = session.storyActive;
    storyLabel.textContent = playing ? t('story.playing') : t('story.start', { count: charCount });
    storyBtn.disabled = playing || charCount < minStory;
    storyBtn.title = charCount < minStory ? t('story.needDrawings', { min: minStory }) : '';
  };
  const startStory = (picks = null, extras = null) => session.playStory({
    host: layout,
    lang: currentLang(),
    storyId: storySelect.value,
    labels: { stop: t('story.stop') },
    picks,
    extras,
  });

  /** Story roles with "pick": true (e.g. the birthday child): the operator taps the drawing. */
  const pickDrawing = (role, cast, taken) => new Promise((resolve) => {
    let done = false;
    const ageInput = role.askAge ? el('input', {
      class: 'input pick-age-input', type: 'number', min: '1', max: '120', step: '1', inputmode: 'numeric',
      placeholder: t('story.agePlaceholder'), id: 'pick-age', 'aria-label': t('story.ageLabel'),
    }) : null;
    const finish = (v) => {
      if (done) return; done = true; modal.close();
      resolve(v === undefined ? undefined : { id: v, age: ageInput ? ageInput.value : null });
    };
    const grid = el('div', { class: 'pick-grid' });
    for (const c of cast) {
      if (taken.has(c.id)) continue;
      const img = thumb(c.texture?.image, 110, !!c.texture?.userData?.flippedY);
      grid.appendChild(el('button', { class: 'pick-card', type: 'button', onclick: () => finish(c.id) },
        img, el('span', {}, c.name || '—')));
    }
    const modal = openModal({
      title: t('story.pickTitle', { title: bi(role.title) }),
      wide: true,
      onClose: () => { if (!done) { done = true; resolve(undefined); } },
      content: el('div', { class: 'pick-body' },
        el('p', { class: 'muted' }, t('story.pickHint', { title: bi(role.title) })),
        ageInput ? el('label', { class: 'pick-age' }, el('span', {}, t('story.ageLabel')), ageInput) : null,
        grid,
        el('div', { class: 'btn-row' },
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => finish(null) }, icon('refresh', 15), t('story.pickRandom')))),
    });
  });

  storyBtn.addEventListener('click', async () => {
    if (storyBtn.disabled) return;
    let picks = null;
    let extras = null;
    try {
      const index = await loadStoryIndex();
      const id = storyForWorld(index, session.manifest || manifest, storySelect.value || 'auto');
      const roles = index.find((s) => s.id === id)?.picks || [];
      const cast = roles.length ? (session.characters?.storyCast() || []) : [];
      if (roles.length && cast.length) {
        picks = {};
        const taken = new Set();
        for (const role of roles) {
          if (taken.size >= cast.length) break;
          const left = cast.filter((c) => !taken.has(c.id));
          // One drawing and nothing to ask → no question.
          const res = left.length === 1 && !role.askAge ? { id: left[0].id } : await pickDrawing(role, cast, taken);
          if (res === undefined) return; // closed → no story
          if (res.id) { picks[role.id] = res.id; taken.add(res.id); }
          if (res.age) extras = { ...(extras || {}), age: res.age };
        }
      }
    } catch (err) { console.warn('[story] pick', err); }
    if (storyBtn.disabled) return;
    startStory(picks, extras);
  });
  const storyPanel = storyEnabled ? el('div', { class: 'story-panel' },
    el('div', { class: 'panel-label' }, t('story.panelTitle')),
    el('label', { class: 'story-field' }, el('span', {}, t('story.chooseStory')), storySelect),
    el('label', { class: 'story-field' }, el('span', {}, t('story.voice')), voiceSelect),
  ) : null;
  if (storyEnabled) paintVoices();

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
      storyPanel,
      el('div', { class: 'btn-col' }, clearBtn, endBtn)
    )
  );

  // — Toolbar —
  document.body.classList.add('in-session');
  const fsBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('world', 15), el('span', {}, t('session.fullscreen')));
  const panelBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('settings', 15), el('span', {}, t('session.showPanel')));
  const qrBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('phone', 15), el('span', {}, t('session.hideQr')));
  // Ambient sound: mute button + volume slider (world background sound only).
  const muteBtn = el('button', { class: 'btn btn-secondary btn-sm sound-btn', type: 'button' });
  const volSlider = el('input', {
    class: 'sound-slider', type: 'range', min: '0', max: '100', step: '5',
    'aria-label': t('session.ambientVolume'), title: t('session.ambientVolume'),
  });
  const paintSound = () => {
    const silent = audio.ambientMuted || audio.ambientLevel === 0;
    muteBtn.replaceChildren(icon(silent ? 'mute' : 'volume', 17));
    const label = silent ? t('session.unmuteAmbient') : t('session.muteAmbient');
    muteBtn.setAttribute('aria-label', label);
    muteBtn.title = label;
    muteBtn.classList.toggle('is-muted', silent);
    volSlider.value = String(Math.round((audio.ambientMuted ? 0 : audio.ambientLevel) * 100));
    volSlider.style.setProperty('--fill', `${volSlider.value}%`);
  };
  muteBtn.addEventListener('click', () => {
    if (!audio.ambientMuted && audio.ambientLevel === 0) audio.setAmbientLevel(0.6);
    else audio.toggleAmbientMuted();
    paintSound();
  });
  volSlider.addEventListener('input', () => { audio.setAmbientLevel(Number(volSlider.value) / 100); paintSound(); });
  paintSound();
  const soundCtl = el('div', { class: 'sound-ctl' }, muteBtn, volSlider);

  const toolbar = el('div', { class: 'session-toolbar' }, qrBtn, panelBtn, fsBtn, soundCtl);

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

  const layout = el('div', { class: 'session-layout' }, stage, qrCard, toolbar, panel, demoBadge, storyEnabled ? storyBtn : null);
  app.appendChild(layout);
  paintStoryBtn();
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
  track(on('characters:changed', ({ count }) => { setCount(count); charCount = count; paintStoryBtn(); }));
  track(on('story:started', () => paintStoryBtn()));
  track(on('story:ended', ({ stopped }) => { paintStoryBtn(); if (!stopped) toast(t('story.ended'), { type: 'success' }); }));
  track(on('i18n:changed', () => { paintStoryBtn(); if (storyEnabled) paintVoices(); }));
  track(on('session:restored', ({ count }) => toast(t('session.restored', { count }), { type: 'info' })));
  track(on('session:started', ({ worldName: wn }) => { worldName = wn; qrWorld.textContent = bi(wn); }));
  track(on('remote:screenChanged', () => drawQr()));
  track(on('i18n:changed', () => drawQr()));

  const restorePage = () => {
    session.stopStory();
    document.body.classList.remove('in-session');
    exitFs();
  };
  track(on('session:ended', () => { offs.forEach((off) => off()); restorePage(); }));

  return {
    cleanup: () => { offs.forEach((off) => off()); restorePage(); },
  };
}
