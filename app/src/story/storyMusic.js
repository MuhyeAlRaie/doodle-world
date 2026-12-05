/**
 * Doodle World — Story Mode: background music + sound effects.
 * Everything is synthesized with WebAudio (offline, no files), on the app's
 * own audio bus, so the master volume in the settings still applies.
 * A story may also bring a real music file later: story.music.file (world folder).
 */

import { audio } from '../core/audio.js';

export class StoryMusic {
  constructor() {
    this.ctx = null;
    this.bus = null;
    this.timer = null;
    this.step = 0;
    this.nextTime = 0;
  }

  _ctx() {
    const ctx = audio._ensureCtx();
    if (!ctx) return null;
    this.ctx = ctx;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.bus.connect(audio.master);
    }
    return ctx;
  }

  /** Gentle music-box arpeggio over a soft pad. */
  start({ chord = [261.63, 329.63, 392.0, 523.25], tempo = 0.45, volume = 0.5 } = {}) {
    const ctx = this._ctx();
    if (!ctx) return;
    this.stopMusic(0);
    this.bus.gain.cancelScheduledValues(ctx.currentTime);
    this.bus.gain.setValueAtTime(this.bus.gain.value, ctx.currentTime);
    this.bus.gain.linearRampToValueAtTime(volume, ctx.currentTime + 2);
    // Progression: I – vi – IV – V built from the story's chord.
    const root = chord[0];
    const ratio = (semi) => Math.pow(2, semi / 12);
    const progression = [0, -3, -7, -5].map((s) => [1, ratio(4), ratio(7), 2].map((r) => root * ratio(s) * r * (s < -4 ? 2 : 1)));
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    const pattern = [0, 1, 2, 3, 2, 1, 2, 1];
    const tick = () => {
      while (this.nextTime < ctx.currentTime + 0.3) {
        const bar = Math.floor(this.step / 8) % progression.length;
        const notes = progression[bar];
        const n = notes[pattern[this.step % 8]];
        this._note(n * 2, this.nextTime, 0.9, 'sine', 0.07);
        this._note(n * 4, this.nextTime, 0.25, 'triangle', 0.015);
        if (this.step % 8 === 0) {
          for (const f of notes.slice(0, 3)) this._note(f / 2, this.nextTime, tempo * 8, 'triangle', 0.035, 0.6);
        }
        this.nextTime += tempo / 2;
        this.step++;
      }
    };
    this.timer = setInterval(tick, 80);
    tick();
  }

  _note(freq, at, dur, type = 'sine', vol = 0.05, attack = 0.01, dest = this.bus) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    g.connect(dest);
    o.start(at);
    o.stop(at + dur + 0.05);
    return o;
  }

  _noise(at, dur, { from = 400, to = 4000, vol = 0.12, type = 'bandpass' } = {}) {
    const ctx = this.ctx;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f); f.connect(g); g.connect(audio.master);
    src.start(at);
  }

  sfx(name) {
    if (!audio.sfxEnabled) return;
    const ctx = this._ctx();
    if (!ctx) return;
    const now = ctx.currentTime + 0.02;
    const m = audio.master;
    switch (name) {
      case 'whoosh': this._noise(now, 1.1, { from: 300, to: 3500, vol: 0.18 }); break;
      case 'rumble': this._noise(now, 2.4, { from: 90, to: 60, vol: 0.35, type: 'lowpass' }); break;
      case 'thud': { const o = this._note(140, now, 0.45, 'sine', 0.35, 0.005, m); o.frequency.exponentialRampToValueAtTime(45, now + 0.4); break; }
      case 'pop': this._note(660, now, 0.12, 'sine', 0.2, 0.004, m); this._note(990, now + 0.05, 0.1, 'sine', 0.12, 0.004, m); break;
      case 'boing': { const o = this._note(220, now, 0.6, 'sine', 0.25, 0.005, m); o.frequency.exponentialRampToValueAtTime(520, now + 0.15); o.frequency.exponentialRampToValueAtTime(260, now + 0.55); break; }
      case 'bubbles': for (let i = 0; i < 7; i++) { const o = this._note(400 + Math.random() * 500, now + i * 0.11, 0.12, 'sine', 0.12, 0.004, m); o.frequency.exponentialRampToValueAtTime(1400, now + i * 0.11 + 0.1); } break;
      case 'sparkle': for (let i = 0; i < 12; i++) this._note(1200 + Math.random() * 1800, now + i * 0.07, 0.35, 'sine', 0.07, 0.004, m); break;
      case 'giggle': for (let i = 0; i < 6; i++) { const o = this._note(700 - i * 30, now + i * 0.11, 0.09, 'triangle', 0.13, 0.004, m); o.frequency.linearRampToValueAtTime(900 - i * 30, now + i * 0.11 + 0.05); } break;
      case 'drumroll': for (let i = 0; i < 24; i++) this._noise(now + i * 0.06, 0.06, { from: 900, to: 700, vol: 0.05 + i * 0.004 }); break;
      case 'fanfare': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => { this._note(f, now + i * 0.14, 0.5, 'sawtooth', 0.05, 0.01, m); this._note(f / 2, now + i * 0.14, 0.5, 'triangle', 0.08, 0.01, m); });
        [523.25, 659.25, 783.99].forEach((f) => this._note(f, now + 0.6, 1.4, 'sawtooth', 0.04, 0.02, m));
        break;
      }
      default: break;
    }
  }

  stopMusic(fade = 1.5) {
    clearInterval(this.timer);
    this.timer = null;
    if (this.ctx && this.bus) {
      const t = this.ctx.currentTime;
      this.bus.gain.cancelScheduledValues(t);
      this.bus.gain.setValueAtTime(this.bus.gain.value, t);
      this.bus.gain.linearRampToValueAtTime(0, t + Math.max(0.01, fade));
    }
  }

  dispose() {
    this.stopMusic(0.6);
    const bus = this.bus;
    setTimeout(() => { try { bus?.disconnect(); } catch { /* gone */ } }, 900);
    this.bus = null;
  }
}
