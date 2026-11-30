/**
 * Doodle World — application entry point.
 * Boot order: settings → configs → i18n → PWA readiness → UI.
 * Also owns view switching (dashboard ⇄ session) and the global error banner.
 */

import { loadSettings, saveSettings } from './core/storage.js';
import { loadConfigs, getConfig } from './core/config.js';
import { init as initI18n, setLang, currentLang, t } from './core/i18n.js';
import { emit, on } from './core/events.js';
import { handleError } from './core/errors.js';
import { audio } from './core/audio.js';
import { session } from './core/session.js';
import { renderDashboard } from './ui/dashboard.js';
import { renderSessionView } from './ui/sessionView.js';
import { toast, el } from './ui/components.js';
import { checkReadiness, repairOfflineFiles, readinessState } from './pwa/readiness.js';
import { registerServiceWorker } from './pwa/register.js';

let settings = null;
let currentView = null;

async function boot() {
  settings = loadSettings();

  // 1) Configs (with operator overrides) — validates the locked capacity rule.
  let config;
  try {
    config = await loadConfigs({ settingsOverrides: settings });
  } catch (err) {
    document.getElementById('app').innerHTML = `<div class="boot-error"><h1>Configuration error</h1><p>${String(err.message)}</p></div>`;
    console.error(err);
    return;
  }

  // 2) Localization (Arabic + English, RTL).
  await initI18n({
    mode: config.language.mode,
    defaultLang: config.language.default,
    persisted: settings.ui.lang ?? localStorage.getItem('dw.lang'),
  });
  on('i18n:changed', ({ lang }) => {
    settings.ui.lang = lang;
    saveSettings(settings);
    localStorage.setItem('dw.lang', lang);
    rerender();
  });

  // 3) Audio defaults.
  audio.setVolume(config.experience.audio?.masterVolume ?? 0.7);

  // 4) Global error surface.
  on('app:error', ({ code, recoverable }) => {
    const msg = t(`errors.${code}.title`) + ' — ' + t(`errors.${code}.detail`);
    toast(msg, { type: recoverable ? 'warn' : 'error' });
  });

  // 5) Render first view.
  renderView('dashboard');

  // 6) PWA registration + readiness indicator.
  registerServiceWorker();
  checkReadiness();
  setInterval(checkReadiness, 30000);

  on('readiness:repaired', ({ ok }) => {
    toast(ok ? t('pwa.offlineReadyFull') : t('dashboard.offlineNotReady'), { type: ok ? 'success' : 'warn' });
  });

  session.init();
  emit('app:ready', { version: config.product.appVersion, edition: config.product.edition });
}

export function renderView(view, params = {}) {
  const app = document.getElementById('app');
  currentView?.cleanup?.();
  app.innerHTML = '';
  currentView = { view, params, cleanup: null };
  if (view === 'dashboard') {
    renderDashboard(app, {
      onStartSession: (worldId) => startSession(worldId),
      settings,
      onSettingsChanged: () => saveSettings(settings),
    });
  } else if (view === 'session') {
    const v = renderSessionView(app, {
      ...params,
      settings,
      onExit: () => endSession(),
    });
    currentView.cleanup = v?.cleanup || null;
  }
}

async function startSession(worldId) {
  const app = document.getElementById('app');
  const cfg = getConfig();
  renderView('session', { worldId, cfg });
  try {
    await session.start(worldId, document.getElementById('world-stage'));
    // Camera start is user-gesture-adjacent (start click) → permission prompt here.
    await session.startCamera(settings.camera.preferredCameraId || undefined);
  } catch (err) {
    handleError(err, { area: 'session' });
  }
}

async function endSession() {
  await session.endSession();
  audio.suspend();
  renderView('dashboard');
  toast(t('session.sessionEnded'), { type: 'success' });
}

function rerender() {
  if (!currentView) return;
  // Re-render the active view in the new language/direction.
  if (currentView.view === 'dashboard') renderView('dashboard');
  // Session view re-renders labels only (3D world must not reload).
}
window.addEventListener('online', () => checkReadiness());
window.addEventListener('offline', () => checkReadiness());

// Debug/test hooks (harmless in production, used by automated tests).
window.__dw = {
  getSession: () => session,
  readinessState,
  repairOfflineFiles,
  setLang,
};

boot();
