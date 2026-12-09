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
import { renderWorldPage } from './ui/worldPage.js';
import { toast, el } from './ui/components.js';
import { checkReadiness, repairOfflineFiles, readinessState } from './pwa/readiness.js';
import { registerServiceWorker } from './pwa/register.js';
import { loadClient, checkLicense, isLoggedIn, login, logout } from './core/license.js';
import { renderLogin, renderBlocked, renderDemoEnded } from './ui/gate.js';

let settings = null;
let currentView = null;
let client = null;

const LICENSE_RECHECK_MS = 5 * 60000;

function bootError(title, err) {
  const box = document.createElement('div');
  box.className = 'boot-error';
  const h = document.createElement('h1'); h.textContent = title;
  const p = document.createElement('p'); p.textContent = String(err?.message || err);
  box.append(h, p);
  const app = document.getElementById('app');
  app.innerHTML = '';
  app.appendChild(box);
  console.error(err);
}

/** branding.config.json colors → CSS variables (so each client's colors show). */
function applyBrandColors(colors = {}) {
  const map = { primary: '--c-primary', accent: '--c-accent', sunny: '--c-sunny', teal: '--c-teal', ink: '--c-ink', paper: '--c-paper', deep: '--c-deep' };
  for (const [k, v] of Object.entries(map)) {
    if (typeof colors[k] === 'string' && /^#[0-9a-f]{3,8}$/i.test(colors[k])) document.documentElement.style.setProperty(v, colors[k]);
  }
}

async function boot() {
  settings = loadSettings();

  // 0) Which client is this screen? (app/clients/<id>/client.json — demo when none)
  try {
    client = await loadClient();
  } catch (err) {
    bootError('Client not found / العميل غير موجود', err);
    return;
  }

  // 1) Configs (with client + operator overrides) — validates the locked capacity rule.
  let config;
  try {
    config = await loadConfigs({ settingsOverrides: settings, client });
  } catch (err) {
    bootError('Configuration error', err);
    return;
  }
  applyBrandColors(config.branding.colors);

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

  // 5) License gate → first view.
  await enter();
  on('demo:timeUp', async () => {
    await session.endSession();
    audio.suspend();
    renderView('demoEnded');
  });
  setInterval(recheckLicense, LICENSE_RECHECK_MS);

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

/** Subscription + login gate. Shows the dashboard only when both pass. */
async function enter() {
  const lic = checkLicense(client);
  if (!lic.ok) { renderView('blocked', { status: lic.status }); return; }
  if (!(await isLoggedIn(client))) { renderView('login'); return; }
  renderView('dashboard');
}

/** Every few minutes: re-read client.json (dates/password may have changed) and re-check. */
async function recheckLicense() {
  try { client = await loadClient(); } catch { /* offline: keep the last copy */ }
  const lic = checkLicense(client);
  const loggedIn = await isLoggedIn(client);
  if (lic.ok && loggedIn) return;
  if (session.active) { await session.endSession(); audio.suspend(); }
  renderView(lic.ok ? 'login' : 'blocked', { status: lic.status });
}

export function signOut() {
  logout(client);
  renderView('login');
}

export function renderView(view, params = {}) {
  const app = document.getElementById('app');
  currentView?.cleanup?.();
  app.innerHTML = '';
  currentView = { view, params, cleanup: null };
  if (view === 'login') {
    renderLogin(app, {
      onSubmit: async (u, p) => {
        const ok = await login(u, p, client);
        if (ok) await enter();
        return ok;
      },
    });
  } else if (view === 'blocked') {
    renderBlocked(app, params);
  } else if (view === 'demoEnded') {
    renderDemoEnded(app, { onBack: () => renderView('dashboard') });
  } else if (view === 'dashboard') {
    renderDashboard(app, {
      onStartSession: (worldId) => startSession(worldId),
      onOpenWorld: (worldId) => renderView('world', { worldId }),
      settings,
      onSettingsChanged: () => saveSettings(settings),
      onSignOut: client?.auth ? () => signOut() : null,
      license: checkLicense(client),
    });
  } else if (view === 'world') {
    renderWorldPage(app, {
      worldId: params.worldId,
      onBack: () => renderView('dashboard'),
      onStartSession: (worldId) => startSession(worldId),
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
  const cfg = getConfig();
  const lic = checkLicense(client);
  if (!lic.ok) { renderView('blocked', { status: lic.status }); return; }
  renderView('session', { worldId, cfg });
  try {
    await session.start(worldId, document.getElementById('world-stage'));
  } catch (err) {
    handleError(err, { area: 'session' });
  }
}

async function endSession() {
  const wasDemo = session.isDemo;
  await session.endSession();
  audio.suspend();
  renderView('dashboard');
  toast(t(wasDemo ? 'demo.sessionEnded' : 'session.sessionEnded'), { type: 'success' });
}

function rerender() {
  if (!currentView) return;
  // Re-render the active view in the new language/direction.
  if (['dashboard', 'world', 'login', 'blocked', 'demoEnded'].includes(currentView.view)) renderView(currentView.view, currentView.params);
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
