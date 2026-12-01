/**
 * Doodle World — settings persistence + local storage monitoring.
 *
 * PRIVACY: only operator preferences are persisted (localStorage).
 * Children's names and drawings live in volatile session memory only and are
 * cleared on session end (spec §20). Nothing is ever sent off-device.
 */

import { logDiagnostic } from './errors.js';

const SETTINGS_KEY = 'dw.settings.v1';

const DEFAULT_SETTINGS = {
  camera: {
    preferredCameraId: null,
    sensitivityProfile: null, // null = use camera.config.json profile
    captureDelayMs: null,
    stabilityFrames: null,
    autoCapture: null,
    resolution: undefined,
    resolutionFallbacks: undefined,
    aspectRatio: undefined,
  },
  experience: {
    askChildName: null,
    showNameLabels: null,
    spawnBurst: null,
    reviewBeforeAdd: null,
    masterVolume: null,
    ambientEnabled: null,
    sfxEnabled: null,
    sectorPreset: undefined, // undefined = untouched, null = explicitly cleared
  },
  ui: { lang: null },
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    return deepMergeDefaults(structuredClone(DEFAULT_SETTINGS), parsed);
  } catch (err) {
    logDiagnostic('warn', 'storage', 'Settings unreadable, using defaults', { error: String(err) });
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  try {
    // Strip nulls: they mean "fall back to config file value".
    const clean = pruneNulls(settings);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
  } catch (err) {
    logDiagnostic('warn', 'storage', 'Could not persist settings', { error: String(err) });
  }
}

function pruneNulls(obj) {
  const out = Array.isArray(obj) ? [] : {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined || v === '') continue;
    if (v && typeof v === 'object') {
      const child = pruneNulls(v);
      if (Object.keys(child).length) out[k] = child;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function deepMergeDefaults(base, patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      base[k] = deepMergeDefaults(base[k] ?? {}, v);
    } else {
      base[k] = v;
    }
  }
  return base;
}

/** Storage quota monitoring (spec §4 PWA requirements). */
export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota, usageMB: usage / 1048576, quotaMB: quota / 1048576 };
  } catch {
    return null;
  }
}

export function formatMB(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}
