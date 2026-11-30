/**
 * Doodle World — capture state machine tests (spec §6.2–6.4).
 * Pure reducer tests: stability gating, countdown, duplicate lock, cooldown.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMachine, step, CaptureState, referenceGrid, gridDiff } from '../app/src/camera/captureController.js';

const P = { stabilityFrames: 3, stabilityDiffThreshold: 7, captureDelayMs: 100, cooldownMs: 500, removalDiffThreshold: 16, maxLockMs: 2000 };

function frames(m, n, opts = {}) {
  let events = [];
  for (let i = 0; i < n; i++) {
    const r = step(m, { type: 'frame', present: true, frameDiff: opts.diff ?? 2, now: opts.now ?? i * 10 }, P);
    m = r.machine;
    events = events.concat(r.events);
  }
  return { m, events };
}

test('stable paper → countdown → capture (spec §6.2/6.3)', () => {
  let m = createMachine(P);
  const { m: m2 } = frames(m, 3);
  assert.equal(m2.state, CaptureState.COUNTDOWN);
  const r = step(m2, { type: 'frame', present: true, frameDiff: 2, now: 5000 }, P);
  const captureEvents = r.events.filter((e) => e.type === 'capture');
  assert.equal(captureEvents.length, 1);
  assert.equal(r.machine.state, CaptureState.PROCESSING);
});

test('unstable paper resets stability accumulation', () => {
  let m = createMachine(P);
  ({ m } = frames(m, 2));
  assert.equal(m.state, CaptureState.PRESENT);
  assert.equal(m.stableFrames, 2);
  const r = step(m, { type: 'frame', present: true, frameDiff: 50, now: 100 }, P); // big motion
  assert.equal(r.machine.stableFrames, 1);
});

test('paper removed mid-detection → back to waiting', () => {
  let m = createMachine(P);
  ({ m } = frames(m, 2));
  const r = step(m, { type: 'frame', present: false, now: 100 }, P);
  assert.equal(r.machine.state, CaptureState.IDLE);
  assert.ok(r.events.some((e) => e.key === 'waiting'));
});

test('duplicate prevention: same paper keeps machine locked (spec §6.4)', () => {
  let m = createMachine(P);
  ({ m } = frames(m, 3));
  ({ machine: m } = step(m, { type: 'frame', present: true, frameDiff: 2, now: 5000 }, P)); // → PROCESSING + capture
  ({ machine: m } = step(m, { type: 'captureDone', refGrid: [10, 10, 10], now: 5010 }, P));
  ({ machine: m } = step(m, { type: 'processOk', now: 6000 }, P));
  assert.equal(m.state, CaptureState.LOCKED);
  // Same paper still present (diff below removal threshold) → stays locked.
  const r = step(m, { type: 'frame', present: true, frameDiff: 2, now: 6500, removedDiff: 3 }, P);
  assert.equal(r.machine.state, CaptureState.LOCKED);
  assert.ok(!r.events.some((e) => e.type === 'released'));
});

test('paper removed → cooldown → re-armed for next drawing (spec §8.3)', () => {
  let m = createMachine(P);
  ({ m } = frames(m, 3));
  ({ machine: m } = step(m, { type: 'frame', present: true, frameDiff: 2, now: 5000 }, P));
  ({ machine: m } = step(m, { type: 'captureDone', refGrid: [10, 10, 10], now: 5010 }, P));
  ({ machine: m } = step(m, { type: 'processOk', now: 6000 }, P));
  const r = step(m, { type: 'frame', present: true, frameDiff: 2, now: 7000, removedDiff: 40 }, P);
  assert.equal(r.machine.state, CaptureState.COOLDOWN);
  assert.ok(r.events.some((e) => e.type === 'released'));
  const r2 = step(r.machine, { type: 'frame', present: true, frameDiff: 2, now: 7000 + 600 }, P);
  assert.equal(r2.machine.state, CaptureState.IDLE);
});

test('lock timeout releases duplicate lock (safety valve)', () => {
  let m = createMachine(P);
  ({ machine: m } = step(m, { type: 'captureDone', refGrid: [1], now: 0 }, P));
  m.state = CaptureState.LOCKED;
  const r = step(m, { type: 'frame', present: true, frameDiff: 2, now: 3000, removedDiff: 1 }, P); // > maxLockMs
  assert.equal(r.machine.state, CaptureState.COOLDOWN);
});

test('processing failure → error → auto re-arm; no capture during error', () => {
  let m = createMachine(P);
  ({ machine: m } = step(m, { type: 'processFail', error: 'BG_REMOVAL_FAILED', now: 1000 }, P));
  assert.equal(m.state, CaptureState.ERROR);
  const r = step(m, { type: 'frame', present: true, frameDiff: 2, now: 1200 }, P);
  assert.ok(!r.events.some((e) => e.type === 'capture'));
  const r2 = step(m, { type: 'frame', present: true, frameDiff: 2, now: 1700 }, P);
  assert.equal(r2.machine.state, CaptureState.IDLE);
});

test('manual capture only in active states (fallback, spec §6.3)', () => {
  let m = createMachine(P);
  const r = step(m, { type: 'forceCapture', now: 0 }, P);
  assert.ok(r.events.some((e) => e.type === 'capture' && e.manual));
  let m2 = createMachine(P);
  m2.state = CaptureState.PROCESSING;
  const r2 = step(m2, { type: 'forceCapture', now: 0 }, P);
  assert.ok(!r2.events.some((e) => e.type === 'capture'));
});

test('reference grid diff detects removal', () => {
  const a = referenceGrid({ data: makeImage(64, 64, [240, 240, 240]), width: 64, height: 64 }, 32);
  const b = referenceGrid({ data: makeImage(64, 64, [40, 60, 90]), width: 64, height: 64 }, 32);
  assert.ok(gridDiff(a, a) < 1);
  assert.ok(gridDiff(a, b) > 16);
});

function makeImage(w, h, [r, g, b]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
  }
  return data;
}
