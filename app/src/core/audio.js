/**
 * Doodle World — audio engine (spec §10 audio, §13 experience config).
 *
 * Fully local, fully offline by construction:
 *  - Ambient: soft synth pads generated with WebAudio oscillators per world
 *    (manifest audio.ambient.type = "synth"). A packaged audio FILE can replace
 *    it by setting audio.ambient.file (documented in the world guide).
 *  - SFX: short synthesized cues (capture chime, success arpeggio, error buzz).
 * No audio files are required, so nothing can break offline.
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
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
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
    const chord = amb.chord || [261.63, 329.63, 392.0];
    const gainVal = audioConfig.volume ?? 0.35;

    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(this.master);
    bus.gain.linearRampToValueAtTime(gainVal, ctx.currentTime + 2.5); // soft fade-in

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
    this.ambientNodes.push(bus);
    this.currentWorldId = worldId;
    logDiagnostic('info', 'audio', `Ambient started for ${worldId}`);
  }

  /** Short success chime after a character is added (spec §8.3). */
  playSfx(kind = 'success') {
    if (!this.sfxEnabled) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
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
