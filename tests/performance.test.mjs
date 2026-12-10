import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectTier, computePixelRatio, nextScale, TIERS } from '../app/src/world/performance.js';

test('detectTier: software rendering is always low', () => {
  assert.equal(detectTier({ gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', cores: 16, memory: 32 }), 'low');
  assert.equal(detectTier({ gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)' }), 'low');
});

test('detectTier: weak integrated / ARM GPUs are low', () => {
  assert.equal(detectTier({ gpu: 'ANGLE (Intel, Intel(R) HD Graphics 520 Direct3D11 vs_5_0 ps_5_0)', cores: 4, memory: 4 }), 'low');
  assert.equal(detectTier({ gpu: 'Mali-G52 MC2', cores: 8, memory: 4, touchOnly: true }), 'low');
});

test('detectTier: typical modern laptop is medium', () => {
  assert.equal(detectTier({ gpu: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0)', cores: 8, memory: 8 }), 'medium');
  assert.equal(detectTier({ gpu: 'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)', cores: 8, memory: 8 }), 'medium');
});

test('detectTier: gaming PCs and Apple silicon are high', () => {
  assert.equal(detectTier({ gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)', cores: 12, memory: 16 }), 'high');
  assert.equal(detectTier({ gpu: 'Apple M2', cores: 8, memory: 8 }), 'high');
});

test('detectTier: unknown GPU on a 4K touch board stays careful', () => {
  assert.equal(detectTier({ gpu: '', screenPixels: 3840 * 2160, touchOnly: true }), 'low');
});

test('computePixelRatio: 4K screen is capped to the tier pixel budget', () => {
  const r = computePixelRatio({ dpr: 1, cssWidth: 3840, cssHeight: 2160, tier: TIERS.medium, scale: 1 });
  assert.ok(3840 * r * 2160 * r <= 1920 * 1080 * 1.01, `ratio ${r} renders too many pixels`);
  const low = computePixelRatio({ dpr: 2, cssWidth: 1920, cssHeight: 1080, tier: TIERS.low, scale: 1 });
  assert.ok(low <= 0.67 + 0.01);
});

test('computePixelRatio: small window on a high tier keeps retina sharpness', () => {
  assert.equal(computePixelRatio({ dpr: 2, cssWidth: 1280, cssHeight: 720, tier: TIERS.high, scale: 1 }), 2);
});

test('nextScale: slow → lower, at floor → downgrade, fast → slowly back up', () => {
  assert.deepEqual(nextScale({ fps: 35, target: 60, scale: 1, minScale: 0.65 }), { scale: 0.9, downgrade: false });
  assert.deepEqual(nextScale({ fps: 30, target: 60, scale: 0.65, minScale: 0.65 }), { scale: 0.65, downgrade: true });
  assert.deepEqual(nextScale({ fps: 60, target: 60, scale: 0.8, minScale: 0.65, goodStreak: 3 }), { scale: 0.85, downgrade: false });
  assert.deepEqual(nextScale({ fps: 60, target: 60, scale: 0.8, minScale: 0.65, goodStreak: 1 }), { scale: 0.8, downgrade: false });
});
