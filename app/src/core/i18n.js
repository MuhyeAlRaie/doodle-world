/**
 * Doodle World — localization (Arabic + English) with RTL/LTR support.
 * All interface strings come from locales/<lang>.json — never hardcoded in UI code.
 * Language switching works fully offline (locales are cached by the service worker).
 */

import { emit } from './events.js';

const RTL_LANGUAGES = new Set(['ar']);

const state = {
  supported: ['ar', 'en'],
  mode: 'ar-en', // 'ar-en' | 'ar-only' | 'en-only'
  lang: 'en',
  dictionaries: { en: null, ar: null },
  loaded: false,
};

function normalizeMode(mode) {
  if (mode === 'ar-only' || mode === 'en-only' || mode === 'ar-en') return mode;
  return 'ar-en';
}

export function languagesEnabled() {
  if (state.mode === 'ar-only') return ['ar'];
  if (state.mode === 'en-only') return ['en'];
  return ['ar', 'en'];
}

export function currentLang() {
  return state.lang;
}

export function isRTL(lang = state.lang) {
  return RTL_LANGUAGES.has(lang);
}

export async function init({ mode = 'ar-en', defaultLang = 'en', persisted = null } = {}) {
  state.mode = normalizeMode(mode);
  const allowed = languagesEnabled();
  let lang = persisted && allowed.includes(persisted) ? persisted : defaultLang;
  if (!allowed.includes(lang)) lang = allowed[0];
  state.lang = lang;

  const fetches = await Promise.all([
    import(/* webpackIgnore: true */ `../../locales/en.json`, { with: { type: 'json' } }).catch(() => null),
    import(/* webpackIgnore: true */ `../../locales/ar.json`, { with: { type: 'json' } }).catch(() => null),
  ]);
  state.dictionaries.en = fetches[0]?.default || null;
  state.dictionaries.ar = fetches[1]?.default || null;

  // Fallback: if a locale file failed to load, reuse the other one so the UI still works.
  if (!state.dictionaries.en && state.dictionaries.ar) state.dictionaries.en = state.dictionaries.ar;
  if (!state.dictionaries.ar && state.dictionaries.en) state.dictionaries.ar = state.dictionaries.en;
  if (!state.dictionaries.en) throw new Error('No locale files could be loaded');
  state.loaded = true;
  applyDocumentDirection();
  return state.lang;
}

export function setLang(lang) {
  if (!languagesEnabled().includes(lang)) return;
  state.lang = lang;
  applyDocumentDirection();
  emit('i18n:changed', { lang, dir: dir() });
}

export function dir(lang = state.lang) {
  return isRTL(lang) ? 'rtl' : 'ltr';
}

function applyDocumentDirection() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = state.lang;
  document.documentElement.dir = dir();
  document.body.classList.toggle('lang-ar', isRTL());
}

/** Resolve a dotted key path like "errors.CAMERA_UNAVAILABLE.title". */
export function t(key, params = null) {
  if (!state.loaded) return key;
  const primary = lookup(state.dictionaries[state.lang], key);
  const fallback = state.lang !== 'en' ? lookup(state.dictionaries.en, key) : null;
  let value = primary !== null ? primary : fallback !== null ? fallback : key;
  if (params && typeof value === 'string') {
    for (const [k, v] of Object.entries(params)) {
      value = value.split(`{${k}}`).join(String(v));
    }
  }
  return value;
}

function lookup(dict, key) {
  if (!dict) return null;
  const parts = key.split('.');
  let node = dict;
  for (const part of parts) {
    if (node && typeof node === 'object' && part in node) node = node[part];
    else return null;
  }
  return typeof node === 'string' || typeof node === 'number' ? String(node) : null;
}

/** Simple bilingual formatter for mixed-language labels: returns the active language value. */
export function bi(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  return obj[state.lang] ?? obj.en ?? obj.ar ?? '';
}
