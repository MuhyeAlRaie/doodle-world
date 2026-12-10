/**
 * Doodle World — Story Mode: the narrator voice.
 *
 * Uses the browser's built-in text-to-speech (Web Speech API): no files, no
 * account, no cost, and every story is read with the children's own names.
 *   - Windows + Microsoft Edge has natural Arabic/English voices
 *     ("Microsoft Salma/Hamed Online (Natural)", "… Aria/Guy …") — best quality.
 *   - Chrome uses the voices of Windows (+ "Google …" voices when online).
 * The operator can pick the voice in the session panel (saved in this browser).
 * If no voice exists for the language, the story still plays with subtitles
 * and timed pauses — nothing breaks.
 */

import { buildNameDictionary, applyNamePronunciation } from './names.js';

const STORAGE_KEY = 'dw.story.voice';

let nameDict = null;
/** config/names-ar.json → how to say the children's Arabic names (loaded once). */
export function loadNameDictionary() {
  if (!nameDict) {
    nameDict = fetch('config/names-ar.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((doc) => buildNameDictionary(doc))
      .catch(() => new Map()); // no dictionary → names are read as before
  }
  return nameDict;
}

function synth() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
}

let voicesReady = null;
/** Voices load asynchronously in Chrome/Edge — wait for them (max ~1.5 s). */
export function loadVoices() {
  const s = synth();
  if (!s) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const now = s.getVoices();
    if (now.length) return resolve(now);
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(s.getVoices()); } };
    s.addEventListener?.('voiceschanged', finish, { once: true });
    setTimeout(finish, 1500);
  }).then((v) => { if (!v.length) voicesReady = null; return v; });
  return voicesReady;
}

const QUALITY = [/natural/i, /online/i, /neural/i, /google/i, /premium|enhanced/i];

/** Voices for a language, best first. */
export function voicesFor(voices, lang) {
  const list = voices.filter((v) => (v.lang || '').toLowerCase().startsWith(lang));
  const score = (v) => {
    let s = 0;
    QUALITY.forEach((re, i) => { if (re.test(v.name)) s += 10 - i; });
    if (v.localService === false) s += 1;
    return s;
  };
  return list.sort((a, b) => score(b) - score(a));
}

export function savedVoiceName(lang) {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')[lang] || null; } catch { return null; }
}

export function saveVoiceName(lang, name) {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (name) all[lang] = name; else delete all[lang];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch { /* private mode */ }
}

export class Narrator {
  /**
   * @param {{lang:'ar'|'en', rate?:number, pitch?:number, volume?:number, preferred?:string[]}} opts
   */
  constructor({ lang = 'ar', rate = 0.95, pitch = 1.05, volume = 1, preferred = [] } = {}) {
    this.lang = lang;
    this.rate = rate;
    this.pitch = pitch;
    this.volume = volume;
    this.preferred = preferred;
    this.voice = null;
    this.stopped = false;
    this._keepAlive = null;
    this.names = [];
    this.nameDict = null;
  }

  /** The children's names in this story — their pronunciation comes from the names dictionary. */
  setNames(names) { this.names = (names || []).filter(Boolean); }

  async init() {
    if (this.lang === 'ar') this.nameDict = await loadNameDictionary();
    const voices = await loadVoices();
    const list = voicesFor(voices, this.lang);
    const saved = savedVoiceName(this.lang);
    this.voice = list.find((v) => v.name === saved)
      || list.find((v) => this.preferred.some((p) => v.name.toLowerCase().includes(String(p).toLowerCase())))
      || list[0] || null;
    return this;
  }

  get hasVoice() { return !!(synth() && this.voice); }

  /** Rough reading time when there is no voice (subtitles only). */
  static estimateMs(text, rate = 1) {
    return Math.max(1800, (String(text).length * 75) / rate + 700);
  }

  /**
   * Read one line. Resolves when finished (or after a safety timeout).
   * @param {string} text
   * @param {{onBoundary?:(charIndex:number)=>void}} hooks
   */
  speak(text, hooks = {}) {
    if (this.stopped) return Promise.resolve();
    const s = synth();
    const est = Narrator.estimateMs(text, this.rate);
    if (!s || !this.voice) {
      return new Promise((r) => {
        const id = setTimeout(() => { this._cancel = null; r(); }, est);
        this._cancel = () => { clearTimeout(id); r(); };
      });
    }
    return new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(safety);
        clearInterval(this._keepAlive);
        this._cancel = null;
        resolve();
      };
      this._cancel = done;
      // Arabic: say the children's names with the right tashkeel (subtitles stay as typed).
      const spoken = this.lang === 'ar' ? applyNamePronunciation(text, this.names, this.nameDict) : text;
      const u = new SpeechSynthesisUtterance(spoken);
      u.voice = this.voice;
      u.lang = this.voice.lang || (this.lang === 'ar' ? 'ar-SA' : 'en-US');
      u.rate = this.rate;
      u.pitch = this.pitch;
      u.volume = this.volume;
      u.onend = done;
      u.onerror = done;
      if (hooks.onBoundary) u.onboundary = (e) => hooks.onBoundary(e.charIndex);
      // Safety: never hang the story if the engine stays silent.
      const safety = setTimeout(done, est * 2.4 + 4000);
      s.speak(u);
      // Chrome's "Google …" voices stop long utterances after ~15 s — keep them awake.
      clearInterval(this._keepAlive);
      if (/google/i.test(this.voice.name)) {
        this._keepAlive = setInterval(() => { if (s.speaking && !s.paused) { s.pause(); s.resume(); } }, 9000);
      }
    });
  }

  stop() {
    this.stopped = true;
    clearInterval(this._keepAlive);
    synth()?.cancel();
    this._cancel?.();
  }
}
