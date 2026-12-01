/**
 * Doodle World — operator dashboard (spec §5).
 * World selection, language, camera/offline status, capacity info, settings.
 */

import { getConfig } from '../core/config.js';
import { bi, t, currentLang, setLang, languagesEnabled } from '../core/i18n.js';
import { on } from '../core/events.js';
import { exportDiagnostics } from '../core/errors.js';
import { storageEstimate, formatMB } from '../core/storage.js';
import { loadWorldManifest, worldPreviewUrl } from '../world/worldLoader.js';
import { session } from '../core/session.js';
import { readinessState, repairOfflineFiles } from '../pwa/readiness.js';
import { el, icon, statusChip, openModal, toast } from './components.js';

let worldCache = null;

async function fetchWorlds() {
  if (worldCache) return worldCache;
  const cfg = getConfig();
  const enabled = cfg.experience.enabledWorlds;
  const worlds = [];
  for (const id of enabled) {
    try {
      const manifest = await loadWorldManifest(id, cfg.worlds);
      worlds.push(manifest);
    } catch (err) {
      console.warn('World unavailable:', id, err);
    }
  }
  worldCache = worlds;
  return worlds;
}

export function renderDashboard(app, { onStartSession, settings, onSettingsChanged }) {
  const cfg = getConfig();
  const offs = [
    on('i18n:changed', () => rerender()),
    on('readiness:changed', () => updateReadinessChip()),
  ];
  const cleanup = () => offs.forEach((off) => off());
  if (app._dashboardCleanup) app._dashboardCleanup();
  app._dashboardCleanup = cleanup;
  // Guard against double renders (main.js and the i18n listener both may
  // trigger a re-render on the same language change).
  app.innerHTML = '';

  let selectedWorld = cfg.experience.defaultWorld;
  const readiness = readinessState();

  // — Header —
  const brand = el('div', { class: 'brand' },
    el('img', { src: cfg.branding.logo.header, alt: '', class: 'brand-logo', onerror: (e) => e.target.remove() }),
    el('div', {},
      el('h1', { class: 'brand-name' }, bi(cfg.branding.businessName)),
      el('div', { class: 'brand-sub' }, cfg.product.poweredByVisible ? t('common.poweredBy') : '')
    )
  );

  const langToggle = languagesEnabled().length > 1
    ? el('div', { class: 'lang-toggle', role: 'group', 'aria-label': t('common.language') },
        ...languagesEnabled().map((lang) =>
          el('button', {
            class: `btn btn-chip${currentLang() === lang ? ' active' : ''}`,
            'aria-pressed': currentLang() === lang ? 'true' : 'false',
            onclick: () => setLang(lang),
          }, lang === 'ar' ? 'العربية' : 'English')
        ))
    : null;

  const readinessChip = el('div', { id: 'readiness-chip' });
  function updateReadinessChip() {
    const r = readinessState();
    readinessChip.innerHTML = '';
    const map = {
      ready: { tone: 'success', icon: 'check', label: t('dashboard.offlineReady') },
      checking: { tone: 'neutral', icon: 'refresh', label: t('dashboard.offlineChecking') },
      'not-ready': { tone: 'warn', icon: 'alert', label: t('dashboard.offlineNotReady') },
      'online-required': { tone: 'warn', icon: 'wifi_off', label: t('dashboard.offlineNotReady') },
      unsupported: { tone: 'neutral', icon: 'alert', label: t('dashboard.offlineNotReady') },
      unknown: { tone: 'neutral', icon: 'refresh', label: t('dashboard.offlineChecking') },
    };
    const m = map[r.status] || map.unknown;
    readinessChip.appendChild(statusChip({ ...m }));
  }
  updateReadinessChip();

  const header = el('header', { class: 'dash-header' },
    brand,
    el('div', { class: 'dash-header-actions' },
      readinessChip,
      langToggle,
      el('button', { class: 'btn btn-ghost', onclick: () => openSettings() }, icon('settings'), t('dashboard.settings'))
    )
  );

  // — Status strip —
  const strip = el('div', { class: 'dash-strip' },
    statusChip({ tone: 'neutral', icon: 'users', label: t('session.characterCount', { count: 0, max: cfg.capacity.maxActiveCharacters }) }),
    statusChip({ tone: 'neutral', icon: 'globe', label: `${t('dashboard.version')} ${cfg.product.appVersion}` }),
    statusChip({
      tone: 'neutral', icon: 'shield',
      label: cfg.product.edition === 'custom-branded' ? t('settings.editionCustom') : t('settings.editionStandard'),
    })
  );

  // — World cards —
  const grid = el('div', { class: 'world-grid', id: 'world-grid' });
  const section = el('section', { class: 'dash-section' },
    el('h2', { class: 'section-title' }, t('dashboard.selectWorld')),
    grid
  );

  function rerender() {
    const scroll = window.scrollY;
    renderDashboard(app, { onStartSession, settings, onSettingsChanged });
    window.scrollTo(0, scroll);
  }

  fetchWorlds().then((worlds) => {
    grid.innerHTML = '';
    if (!worlds.length) {
      grid.appendChild(el('div', { class: 'empty-note' }, t('dashboard.noWorlds')));
      return;
    }
    for (const w of worlds) {
      const card = el('article', { class: `world-card${w.id === selectedWorld ? ' selected' : ''}`, role: 'button', tabindex: '0' },
        el('div', { class: 'world-thumb' },
          el('img', {
            src: worldPreviewUrl(w.id, cfg.worlds.worldsRoot),
            alt: bi(w.name),
            loading: 'lazy',
            onerror: (e) => { e.target.style.display = 'none'; e.target.parentElement.classList.add('fallback', `wf-${w.id}`); },
          }),
          el('span', { class: 'world-badge' }, w.id === selectedWorld ? t('worldCard.selected') : '')
        ),
        el('div', { class: 'world-body' },
          el('h3', {}, bi(w.name)),
          el('p', {}, bi(w.description)),
          el('button', {
            class: 'btn btn-primary',
            onclick: (e) => { e.stopPropagation(); onStartSession(w.id); },
          }, icon('play', 16), t('worldCard.start'))
        )
      );
      const select = () => {
        selectedWorld = w.id;
        grid.querySelectorAll('.world-card').forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
        grid.querySelectorAll('.world-badge').forEach((b) => (b.textContent = ''));
        card.querySelector('.world-badge').textContent = t('worldCard.selected');
      };
      card.addEventListener('click', select);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); } });
      grid.appendChild(card);
    }
  });

  // — Settings modal —
  function openSettings() {
    const content = buildSettingsContent(settings, onSettingsChanged);
    openModal({ title: t('settings.title'), content, wide: true });
  }

  app.appendChild(header);
  app.appendChild(strip);
  app.appendChild(section);
  app.appendChild(el('footer', { class: 'dash-footer' },
    cfg.product.poweredByVisible ? el('span', {}, t('common.poweredBy')) : null,
    el('span', { class: 'privacy-hint' }, t('settings.privacyNote'))
  ));
}

function buildSettingsContent(settings, persist) {
  const cfg = getConfig();
  const camCfg = cfg.camera;
  const expCfg = cfg.experience;

  const applyDetection = (patch) => {
    Object.assign(camCfg.detection, patch);
    settings.camera = { ...settings.camera, ...mapDetectionToSettings(camCfg.detection) };
    persist();
    session._applyMachineParams();
  };

  const content = el('div', { class: 'settings-body' });

  // Camera section
  const cameraSelect = el('select', { class: 'input', id: 'setting-camera' },
    el('option', { value: '' }, t('settings.selectCamera'))
  );
  navigator.mediaDevices?.enumerateDevices?.().then((devices) => {
    for (const d of devices.filter((x) => x.kind === 'videoinput')) {
      cameraSelect.appendChild(el('option', { value: d.deviceId }, d.label || `Camera ${cameraSelect.children.length}`));
    }
    if (settings.camera.preferredCameraId) cameraSelect.value = settings.camera.preferredCameraId;
  }).catch(() => {});
  cameraSelect.addEventListener('change', () => {
    settings.camera.preferredCameraId = cameraSelect.value || null;
    persist();
  });

  // Capture size: phone-photo by default; lower presets for slow devices / old webcams.
  const QUALITY = {
    phone: { w: 4032, h: 3024, fb: [[2592, 1944], [1920, 1440], [1280, 960], [1280, 720]] },
    high: { w: 3264, h: 2448, fb: [[1920, 1440], [1280, 960], [1280, 720]] },
    standard: { w: 1920, h: 1440, fb: [[1280, 960], [1280, 720]] },
    webcam: { w: 1280, h: 720, fb: [] },
  };
  const currentQuality = () => {
    const w = camCfg.resolution?.width || 4032;
    return Object.entries(QUALITY).find(([, q]) => q.w === w)?.[0] || 'phone';
  };
  const qualitySelect = el('select', { class: 'input' },
    el('option', { value: 'phone' }, t('settings.qualityPhone')),
    el('option', { value: 'high' }, t('settings.qualityHigh')),
    el('option', { value: 'standard' }, t('settings.qualityStandard')),
    el('option', { value: 'webcam' }, t('settings.qualityWebcam'))
  );
  qualitySelect.value = currentQuality();
  qualitySelect.addEventListener('change', () => {
    const q = QUALITY[qualitySelect.value];
    const resolution = { width: q.w, height: q.h };
    settings.camera.resolution = resolution;
    settings.camera.resolutionFallbacks = q.fb;
    settings.camera.aspectRatio = qualitySelect.value === 'webcam' ? 16 / 9 : 4 / 3;
    camCfg.resolution = resolution; camCfg.resolutionFallbacks = q.fb; camCfg.aspectRatio = settings.camera.aspectRatio;
    persist();
    toast(t('settings.qualityApplied'), { type: 'info' });
  });

  content.appendChild(fieldset(t('settings.camera'), [
    row(t('settings.selectCamera'), cameraSelect),
    row(t('settings.captureQuality'), qualitySelect),
  ]));

  // Detection section
  const sens = el('select', { class: 'input' },
    el('option', { value: 'low' }, t('settings.sensitivityLow')),
    el('option', { value: 'balanced' }, t('settings.sensitivityBalanced')),
    el('option', { value: 'high' }, t('settings.sensitivityHigh'))
  );
  sens.value = settings.camera.sensitivityProfile || camCfg.detection.profile || 'balanced';
  sens.addEventListener('change', () => {
    settings.camera.sensitivityProfile = sens.value;
    const profiles = {
      low: { stabilityFrames: 16, stabilityDiffThreshold: 5.5, captureDelayMs: 1100 },
      balanced: { stabilityFrames: 10, stabilityDiffThreshold: 7.0, captureDelayMs: 700 },
      high: { stabilityFrames: 6, stabilityDiffThreshold: 9.0, captureDelayMs: 400 },
    };
    applyDetection(profiles[sens.value]);
    syncSliders();
  });

  const delay = slider(settings.camera.captureDelayMs ?? camCfg.detection.captureDelayMs, 300, 2000, 100, (v) => {
    settings.camera.captureDelayMs = v;
    applyDetection({ captureDelayMs: v });
  });
  const stability = slider(settings.camera.stabilityFrames ?? camCfg.detection.stabilityFrames, 4, 30, 1, (v) => {
    settings.camera.stabilityFrames = v;
    applyDetection({ stabilityFrames: v });
  });
  function syncSliders() {
    delay.input.value = camCfg.detection.captureDelayMs;
    delay.value.textContent = `${camCfg.detection.captureDelayMs} ms`;
    stability.input.value = camCfg.detection.stabilityFrames;
    stability.value.textContent = String(camCfg.detection.stabilityFrames);
  }

  const autoCapture = checkbox(settings.camera.autoCapture ?? camCfg.autoCapture, (v) => {
    settings.camera.autoCapture = v; persist();
  }, t('settings.autoCapture'));
  const manualFallback = checkbox(camCfg.manualCaptureFallback, (v) => {
    camCfg.manualCaptureFallback = v; persist();
  }, t('settings.manualFallback'));

  content.appendChild(fieldset(t('settings.detection'), [
    row(t('settings.sensitivity'), sens),
    row(t('settings.captureDelay'), delay.root),
    row(t('settings.stability'), stability.root),
    row('', autoCapture),
    row('', manualFallback),
  ]));

  // Audio section
  const volume = slider(settings.experience.masterVolume ?? expCfg.audio.masterVolume, 0, 1, 0.05, (v) => {
    settings.experience.masterVolume = v;
    expCfg.audio.masterVolume = v;
    persist();
    session && import('../core/audio.js').then(({ audio }) => audio.setVolume(v));
  });
  const ambient = checkbox(settings.experience.ambientEnabled ?? expCfg.audio.ambientEnabled, (v) => {
    settings.experience.ambientEnabled = v; expCfg.audio.ambientEnabled = v; persist();
  }, t('settings.ambient'));
  const sfx = checkbox(settings.experience.sfxEnabled ?? expCfg.audio.sfxEnabled, (v) => {
    settings.experience.sfxEnabled = v; expCfg.audio.sfxEnabled = v; persist();
  }, t('settings.sfx'));
  content.appendChild(fieldset(t('settings.audio'), [
    row(t('settings.masterVolume'), volume.root),
    row('', ambient),
    row('', sfx),
  ]));

  // Experience section
  const askName = checkbox(settings.experience.askChildName ?? expCfg.session.askChildName, (v) => {
    settings.experience.askChildName = v; expCfg.session.askChildName = v; persist();
  }, t('settings.askName'));
  const labels = checkbox(settings.experience.showNameLabels ?? expCfg.session.showNameLabels, (v) => {
    settings.experience.showNameLabels = v; expCfg.session.showNameLabels = v; persist();
  }, t('settings.nameLabels'));
  const burst = checkbox(settings.experience.spawnBurst ?? expCfg.visualEffects.spawnBurst, (v) => {
    settings.experience.spawnBurst = v; expCfg.visualEffects.spawnBurst = v; persist();
  }, t('settings.spawnEffects'));

  const review = checkbox(settings.experience.reviewBeforeAdd ?? expCfg.session.reviewBeforeAdd, (v) => {
    settings.experience.reviewBeforeAdd = v; expCfg.session.reviewBeforeAdd = v; expCfg.reviewBeforeAdd = v; persist();
  }, t('settings.reviewBeforeAdd'));

  const presetSelect = el('select', { class: 'input' },
    el('option', { value: '' }, t('settings.presetNone')),
    ...(cfg.presets?.presets || []).map((p) => el('option', { value: p.id }, bi(p.name)))
  );
  presetSelect.value = settings.experience.sectorPreset ?? expCfg.sectorPreset ?? '';
  presetSelect.addEventListener('change', () => {
    settings.experience.sectorPreset = presetSelect.value || null;
    persist();
    toast(`${t('settings.sectorPreset')}: ${presetSelect.value || '—'} (${t('dashboard.version')}: ${t('common.apply')} → ${t('dashboard.startSession')})`, { type: 'info' });
  });

  content.appendChild(fieldset(t('settings.experience'), [
    row('', askName),
    row('', labels),
    row('', burst),
    row('', review),
    row(t('settings.sectorPreset'), presetSelect),
  ]));

  // Offline & storage
  const storageLine = el('div', { class: 'storage-line' }, t('dashboard.offlineChecking'));
  storageEstimate().then((est) => {
    if (est) storageLine.textContent = t('settings.storageUsed', { used: formatMB(est.usage), quota: formatMB(est.quota) });
    else storageLine.textContent = '';
  });
  const repairBtn = el('button', { class: 'btn btn-secondary', onclick: async () => {
    repairBtn.disabled = true;
    await repairOfflineFiles();
    repairBtn.disabled = false;
  } }, icon('download', 16), t('settings.repairCache'));
  content.appendChild(fieldset(t('settings.offline'), [
    row('', storageLine),
    row('', repairBtn),
  ]));

  // About
  content.appendChild(fieldset(t('settings.about'), [
    row(t('settings.edition'), el('span', { class: 'muted' }, cfg.product.edition === 'custom-branded' ? t('settings.editionCustom') : t('settings.editionStandard'))),
    row('', el('span', { class: 'muted lock-note' }, icon('shield', 14), ' ' + t('settings.capacityLocked'))),
    row('', el('span', { class: 'muted privacy' }, t('settings.privacyNote'))),
  ]));

  // Diagnostics
  const exportBtn = el('button', { class: 'btn btn-ghost', onclick: () => {
    const blob = new Blob([exportDiagnostics()], { type: 'text/plain' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'doodle-world-diagnostics.txt' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } }, icon('download', 16), t('settings.exportLogs'));
  content.appendChild(fieldset(t('settings.diagnostics'), [row('', exportBtn)]));

  return content;
}

function mapDetectionToSettings(d) {
  // Inverse of the profile presets: persist effective values.
  return {
    captureDelayMs: d.captureDelayMs,
    stabilityFrames: d.stabilityFrames,
  };
}

function fieldset(title, children) {
  return el('fieldset', { class: 'settings-fieldset' },
    el('legend', {}, title),
    ...children.filter(Boolean)
  );
}

function row(label, control) {
  return el('div', { class: 'settings-row' },
    label ? el('label', { class: 'settings-label' }, label) : el('span'),
    control
  );
}

function slider(value, min, max, step, onInput) {
  const valueLabel = el('span', { class: 'slider-value' }, String(value));
  const input = el('input', { type: 'range', min, max, step, value, class: 'slider' });
  input.addEventListener('input', () => {
    valueLabel.textContent = String(input.value);
    onInput(Number(input.value));
  });
  const root = el('div', { class: 'slider-row' }, input, valueLabel);
  return { root, input, value: valueLabel };
}

function checkbox(checked, onChange, label) {
  const id = `chk-${Math.random().toString(36).slice(2, 8)}`;
  return el('label', { class: 'check-row', for: id },
    el('input', { type: 'checkbox', id, checked: !!checked || undefined, onchange: (e) => onChange(e.target.checked) }),
    el('span', {}, label)
  );
}
