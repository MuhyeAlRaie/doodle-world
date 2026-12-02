/**
 * Doodle World — offline readiness (spec §4 PWA requirements).
 * Verifies every critical asset is present in the local caches before allowing
 * offline sessions; drives the readiness indicator and the repair flow.
 */

import { emit } from '../core/events.js';
import { logDiagnostic } from '../core/errors.js';

const state = {
  status: 'unknown', // unknown | checking | ready | not-ready | unsupported | online-required
  missing: [],
  total: 0,
};

function swAvailable() {
  return 'serviceWorker' in navigator && navigator.serviceWorker.controller;
}

async function askSW(message, timeoutMs = 8000) {
  if (!swAvailable()) return null;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    channel.port1.onmessage = (ev) => {
      clearTimeout(timer);
      resolve(ev.data);
    };
    navigator.serviceWorker.controller.postMessage(message, [channel.port2]);
  });
}

export async function checkReadiness() {
  if (!('serviceWorker' in navigator)) {
    state.status = 'unsupported';
    emit('readiness:changed', { ...state });
    return state;
  }
  state.status = 'checking';
  emit('readiness:changed', { ...state });
  const res = await askSW({ type: 'CHECK_READINESS' });
  if (!res) {
    state.status = navigator.onLine ? 'checking' : 'not-ready';
  } else {
    state.total = res.total;
    state.missing = res.missing || [];
    state.status = state.missing.length === 0 ? 'ready' : 'not-ready';
    if (state.missing.length && !navigator.onLine) state.status = 'online-required';
  }
  emit('readiness:changed', { ...state });
  logDiagnostic('info', 'pwa', `Readiness: ${state.status}`, { missing: state.missing.length, total: state.total });
  return state;
}

/** Re-download missing critical assets (requires being online once). */
export async function repairOfflineFiles() {
  if (!navigator.onLine) {
    emit('readiness:repair-needed-online', {});
    return checkReadiness();
  }
  state.status = 'checking';
  emit('readiness:changed', { ...state });
  const res = await askSW({ type: 'RECACHE' }, 120000);
  if (res) {
    state.total = res.total;
    state.missing = res.missing || [];
  }
  state.status = state.missing.length === 0 ? 'ready' : 'not-ready';
  emit('readiness:changed', { ...state });
  emit('readiness:repaired', { ok: state.status === 'ready' });
  return state;
}

export function readinessState() {
  return { ...state };
}
