/**
 * Doodle World — audio engine (spec §10 audio, §13 experience config).
 *
 * Fully local, fully offline by construction:
 *  - Ambient: soft synth pads generated with WebAudio oscillators per world
 *    (manifest audio.ambient.type = "synth"), OR a custom looping music file:
 *      "audio": { "ambient": { "type": "file", "file": "music.mp3" }, "volume": 0.35 }
 *  - SFX: short synthesized cues, OR custom files per world:
 *      "audio": { "sfxFiles": { "success": "join.mp3", "error": "oops.mp3" } }
 *    Files live in the world folder (worlds/<id>/…); mp3 / ogg / wav / m4a.
 * A missing or broken file falls back to the synth sound, so nothing can break.
 */

import { logDiagnostic } from './errors.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ambientNodes = [];
    this.sfxEnabled = true;
    this.ambientEnabled = true;
    this.volume = 0.7;
    this.currentWorldId = null;
    this.sfxBuffers = new Map(); // kind → AudioBuffer (custom per-world sounds)
    this._ambientToken = 0;
    // Operator control for the world's ambient sound only (music/SFX/story untouched).
    this.ambientOut = null;
    this.ambientLevel = 1;
    this.ambientMuted = false;
    try {
      const saved = JSON.parse(localStorage.getItem('dw.ambientSound') || 'null');
      if (saved && Number.isFinite(saved.level)) this.ambientLevel = Math.min(1, Math.max(0, saved.level));
      if (saved && typeof saved.muted === 'boolean') this.ambientMuted = saved.muted;
    } catch { /* storage unavailable */ }
  }

  _ambientGain() { return this.ambientMuted ? 0 : this.ambientLevel; }

  _saveAmbientPrefs() {
    try { localStorage.setItem('dw.ambientSound', JSON.stringify({ level: this.ambientLevel, muted: this.ambientMuted })); } catch { /* ignore */ }
  }

  _applyAmbientGain() {
    if (!this.ambientOut || !this.ctx) return;
    this.ambientOut.gain.setTargetAtTime(this._ambientGain(), this.ctx.currentTime, 0.05);
  }

  /** Ambient volume 0…1 (multiplies the world's own ambient volume). Setting it > 0 unmutes. */
  setAmbientLevel(v) {
    this.ambientLevel = Math.min(1, Math.max(0, Number(v) || 0));
    if (this.ambientLevel > 0) this.ambientMuted = false;
    this._applyAmbientGain();
    this._saveAmbientPrefs();
  }

  setAmbientMuted(muted) {
    this.ambientMuted = !!muted;
    this._applyAmbientGain();
    this._saveAmbientPrefs();
  }

  toggleAmbientMuted() { this.setAmbientMuted(!this.ambientMuted); return this.ambientMuted; }

  /** Fetch + decode a sound file from the world folder (null on any failure). */
  async _loadBuffer(worldId, file) {
    if (!file || typeof file !== 'string' || /^(https?:)?\/\//i.test(file) || file.includes('..')) return null;
    try {
      const res = await fetch(`worlds/${worldId}/${file}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await this.ctx.decodeAudioData(await res.arrayBuffer());
    } catch (err) {
      logDiagnostic('warn', 'audio', `Sound file unavailable: worlds/${worldId}/${file} — using the built-in sound`, { error: String(err?.message || err) });
      return null;
    }
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.ambientOut = this.ctx.createGain();
      this.ambientOut.gain.value = this._ambientGain();
      this.ambientOut.connect(this.master);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  stopAmbient() {
    for (const n of this.ambientNodes) {
      try { n.stop?.(); n.disconnect?.(); } catch { /* already stopped */ }
    }
    this.ambientNodes = [];
    this.currentWorldId = null;
    this._ambientToken++;
  }

  /**
   * Start ambient pad for a world manifest.
   * @param {object} audioConfig manifest.audio {ambient:{type:'synth',chord[],character}, volume}
   */
  playAmbient(worldId, audioConfig = {}) {
    const ctx = this._ensureCtx();
    if (!ctx || !this.ambientEnabled) return;
    if (this.currentWorldId === worldId) return;
    this.stopAmbient();
    const amb = audioConfig.ambient || {};
    const gainVal = audioConfig.volume ?? 0.35;
    this.currentWorldId = worldId;
    const token = this._ambientToken;

    // Custom per-world sound effects (preloaded; synth stays as fallback).
    this.sfxBuffers = new Map();
    for (const [kind, file] of Object.entries(audioConfig.sfxFiles || {})) {
      this._loadBuffer(worldId, file).then((buf) => { if (buf && token === this._ambientToken) this.sfxBuffers.set(kind, buf); });
    }

    if (amb.type === 'file' && amb.file) {
      this._loadBuffer(worldId, amb.file).then((buf) => {
        if (token !== this._ambientToken) return; // world changed meanwhile
        if (buf) this._startFileAmbient(buf, gainVal, amb.loop !== false);
        else this._startSynthAmbient(amb, gainVal);
        logDiagnostic('info', 'audio', `Ambient started for ${worldId} (${buf ? 'file ' + amb.file : 'synth fallback'})`);
      });
      return;
    }
    this._startSynthAmbient(amb, gainVal);
    logDiagnostic('info', 'audio', `Ambient started for ${worldId}`);
  }

  _fadeBus(gainVal) {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(this.ambientOut || this.master);
    bus.gain.linearRampToValueAtTime(gainVal, ctx.currentTime + 2.5); // soft fade-in
    this.ambientNodes.push(bus);
    return bus;
  }

  _startFileAmbient(buffer, gainVal, loop) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.connect(this._fadeBus(gainVal));
    src.start();
    this.ambientNodes.push(src);
  }

  _startSynthAmbient(amb, gainVal) {
    const ctx = this.ctx;
    const chord = amb.chord || [261.63, 329.63, 392.0];
    const bus = this._fadeBus(gainVal);

    for (const freq of chord) {
      const osc = ctx.createOscillator();
      osc.type = amb.character === 'deep' ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (Math.random() - 0.5) * 8;
      const g = ctx.createGain();
      g.gain.value = 0.28 / chord.length * 2;
      // Slow breathing LFO for life.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.08 + Math.random() * 0.06;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = g.gain.value * 0.5;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      lfo.start();
      osc.connect(g);
      g.connect(bus);
      osc.start();
      this.ambientNodes.push(osc, lfo, g, lfoGain);
    }
  }

  /** Short success chime after a character is added (spec §8.3). */
  playSfx(kind = 'success') {
    if (!this.sfxEnabled) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const custom = this.sfxBuffers?.get(kind);
    if (custom) {
      const src = ctx.createBufferSource();
      src.buffer = custom;
      src.connect(this.master);
      src.start();
      return;
    }
    const now = ctx.currentTime;
    const note = (freq, start, dur, type = 'sine', vol = 0.16) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now + start);
      g.gain.linearRampToValueAtTime(vol, now + start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.05);
    };
    switch (kind) {
      case 'success':
        note(523.25, 0, 0.35);
        note(659.25, 0.12, 0.35);
        note(783.99, 0.24, 0.5);
        break;
      case 'shutter':
        note(880, 0, 0.06, 'square', 0.06);
        note(660, 0.05, 0.05, 'square', 0.05);
        break;
      case 'detected':
        note(740, 0, 0.12, 'sine', 0.08);
        break;
      case 'error':
        note(196, 0, 0.25, 'sawtooth', 0.07);
        note(185, 0.22, 0.3, 'sawtooth', 0.06);
        break;
    }
  }

  suspend() {
    this.ctx?.suspend?.().catch(() => {});
  }

  resume() {
    this.ctx?.resume?.().catch(() => {});
  }
}

export const audio = new AudioEngine();
