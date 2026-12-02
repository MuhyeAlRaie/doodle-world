/**
 * Doodle World — Supabase connection settings + client factory (host and phone).
 * Settings live in config/remote.config.json (URL + anon/publishable key — both
 * are public by design; security comes from Row Level Security, see
 * supabase/setup.sql).
 */

import { SCREEN_HEADER, newScreenId, isValidScreenId } from './protocol.js';

const REMOTE_DEFAULTS = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  table: 'doodle_uploads',
  channelPrefix: 'doodle-world:',
  uploadPage: 'upload.html',
  publicBaseUrl: null,
  pollIntervalMs: 6000,
  maxImageBytes: 1500000,
  mobile: {
    maxPhotoSide: 2400,
    backgroundRemoval: { engine: 'lab' },
  },
};

export function withRemoteDefaults(raw = {}) {
  return {
    ...REMOTE_DEFAULTS,
    ...raw,
    mobile: { ...REMOTE_DEFAULTS.mobile, ...(raw.mobile || {}) },
  };
}

export async function loadRemoteConfig(url = 'config/remote.config.json') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`remote config ${res.status}`);
  return withRemoteDefaults(await res.json());
}

export function isRemoteConfigured(remote) {
  // https only — plain http is accepted for a local Supabase (supabase start) during development.
  const urlOk = /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$))/.test(remote?.supabaseUrl || '');
  return !!(urlOk && remote.supabaseAnonKey && remote.supabaseAnonKey.length > 20);
}

let libPromise = null;
function loadLib() {
  libPromise ||= import(new URL('../../vendor/supabase/supabase.bundle.js', import.meta.url).href);
  return libPromise;
}

/** Supabase client that identifies as one screen (header used by RLS). */
export async function createScreenClient(remote, screenId) {
  const { createClient } = await loadLib();
  return createClient(remote.supabaseUrl, remote.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { [SCREEN_HEADER]: screenId } },
    realtime: { params: { eventsPerSecond: 5 } },
  });
}

/* ---------------- this browser's screen id (host only) ---------------- */

const SCREEN_KEY = 'dw.screenId';

/** Stable per-browser screen id → the QR code stays the same across reloads. */
export function getScreenId() {
  let id = null;
  try { id = localStorage.getItem(SCREEN_KEY); } catch { /* private mode */ }
  if (!isValidScreenId(id)) {
    id = newScreenId();
    try { localStorage.setItem(SCREEN_KEY, id); } catch { /* ignore */ }
  }
  return id;
}

/** New QR code (old printed/photographed QR codes stop working). */
export function regenerateScreenId() {
  const id = newScreenId();
  try { localStorage.setItem(SCREEN_KEY, id); } catch { /* ignore */ }
  return id;
}
