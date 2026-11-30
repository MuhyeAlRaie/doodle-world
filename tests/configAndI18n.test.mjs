/**
 * Doodle World — i18n + config validation tests (spec §16, §13, §9).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const appRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'app');

test('en.json and ar.json have identical key structures (spec §16)', () => {
  const en = JSON.parse(readFileSync(join(appRoot, 'locales/en.json'), 'utf8'));
  const ar = JSON.parse(readFileSync(join(appRoot, 'locales/ar.json'), 'utf8'));
  const keyify = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keyify(v, `${prefix}${k}.`) : [`${prefix}${k}`]
  ).sort();
  const enKeys = keyify(en);
  const arKeys = keyify(ar);
  assert.deepEqual(enKeys, arKeys);
  assert.ok(enKeys.length > 100, `too few keys: ${enKeys.length}`);
});

test('capture status pipeline has all 12 operator states (spec §8.4)', () => {
  const en = JSON.parse(readFileSync(join(appRoot, 'locales/en.json'), 'utf8'));
  const ar = JSON.parse(readFileSync(join(appRoot, 'locales/ar.json'), 'utf8'));
  const required = ['waiting', 'detected', 'stabilizing', 'capturing', 'cropping', 'removingBg', 'optimizing', 'creating', 'adding', 'added', 'readyNext', 'error'];
  for (const key of required) {
    assert.ok(en.captureStatus[key], `en missing captureStatus.${key}`);
    assert.ok(ar.captureStatus[key], `ar missing captureStatus.${key}`);
  }
});

test('all 18+ error codes are bilingual (spec §22)', () => {
  const en = JSON.parse(readFileSync(join(appRoot, 'locales/en.json'), 'utf8'));
  const ar = JSON.parse(readFileSync(join(appRoot, 'locales/ar.json'), 'utf8'));
  for (const code of ['CAMERA_PERMISSION_DENIED', 'CAMERA_UNAVAILABLE', 'CAMERA_DISCONNECTED', 'PAPER_NOT_DETECTED', 'DRAWING_UNSTABLE', 'POOR_LIGHTING', 'BLURRY_IMAGE', 'CROP_FAILED', 'BG_REMOVAL_FAILED', 'BG_REMOVAL_LOW_QUALITY', 'WEBP_FAILED_PNG_FALLBACK', 'IMAGE_TIMEOUT', 'CHARACTER_CREATE_FAILED', 'RENDER_FAILED', 'WORLD_ASSET_MISSING', 'WORLD_INVALID', 'CACHE_CORRUPTED', 'STORAGE_LOW', 'OFFLINE_ASSET_MISSING', 'UNKNOWN']) {
    assert.ok(en.errors[code]?.title && en.errors[code]?.detail, `en missing ${code}`);
    assert.ok(ar.errors[code]?.title && ar.errors[code]?.detail, `ar missing ${code}`);
  }
});

test('capacity.config.json enforces the locked 30-character rule (spec §9, §13)', () => {
  const cap = JSON.parse(readFileSync(join(appRoot, 'config/capacity.config.json'), 'utf8'));
  assert.equal(cap.maxActiveCharacters, 30);
  assert.equal(cap.fifoReplacement, true);
  assert.equal(cap.locked, true);
  assert.equal(cap.replacementPolicy, 'successful-addition-order');
  assert.equal(cap.removeBeforeAdd, false);
});

test('all four world manifests are valid and bilingual (spec §11, §12)', () => {
  const ids = ['magical-garden', 'underwater-adventure', 'outer-space', 'enchanted-forest'];
  for (const id of ids) {
    const m = JSON.parse(readFileSync(join(appRoot, `worlds/${id}/world.json`), 'utf8'));
    assert.equal(m.id, id);
    assert.ok(m.name.ar && m.name.en, `${id} missing bilingual name`);
    assert.ok(m.description.ar && m.description.en, `${id} missing bilingual description`);
    assert.ok(Array.isArray(m.spawnPoints) && m.spawnPoints.length >= 5, `${id} needs spawn points`);
    assert.ok(m.boundaries?.min?.length === 3 && m.boundaries?.max?.length === 3);
    assert.ok(Array.isArray(m.characterScale) && m.characterScale.length === 2);
    assert.ok(m.movement?.profile, `${id} missing movement profile`);
    assert.ok(m.environment?.type === 'procedural' || m.environment?.type === 'glb');
    assert.ok(m.compatibility?.minAppVersion, `${id} missing compatibility`);
  }
  // Movement profiles differ per world (spec §11): garden wander, underwater swim, space float
  const garden = JSON.parse(readFileSync(join(appRoot, 'worlds/magical-garden/world.json'), 'utf8'));
  const underwater = JSON.parse(readFileSync(join(appRoot, 'worlds/underwater-adventure/world.json'), 'utf8'));
  const space = JSON.parse(readFileSync(join(appRoot, 'worlds/outer-space/world.json'), 'utf8'));
  const forest = JSON.parse(readFileSync(join(appRoot, 'worlds/enchanted-forest/world.json'), 'utf8'));
  assert.equal(garden.movement.profile, 'wander');
  assert.equal(underwater.movement.profile, 'swim');
  assert.equal(space.movement.profile, 'float');
  assert.equal(forest.movement.profile, 'hop');
});

test('seven sector presets with all required fields (spec §15)', () => {
  const presets = JSON.parse(readFileSync(join(appRoot, 'config/sectors/presets.json'), 'utf8')).presets;
  assert.equal(presets.length, 7);
  for (const p of presets) {
    assert.ok(p.id && p.name.ar && p.name.en, `${p.id} missing bilingual name`);
    assert.ok(p.welcome?.ar && p.welcome?.en, `${p.id} missing bilingual welcome`);
    assert.ok(p.colors?.primary, `${p.id} missing colors`);
    assert.ok(typeof p.experienceDurationMin === 'number', `${p.id} missing duration`);
    assert.ok(p.recommendedWorld, `${p.id} missing world`);
    assert.ok(p.soundProfile && typeof p.soundProfile.volume === 'number', `${p.id} missing sound`);
    assert.ok(p.visualStyle && p.operatorWorkflow && p.interactionStyle, `${p.id} missing style/workflow`);
  }
});

test('precache manifest covers shell, vendors, locales, configs, worlds (spec §4)', () => {
  const raw = readFileSync(join(appRoot, 'precache.js'), 'utf8');
  const urls = raw.match(/"(?:\.\/[^"]+)"/g).map((s) => s.slice(1, -1));
  const must = [
    './index.html', './styles.css', './manifest.webmanifest',
    './vendor/three/three.module.js', './vendor/three/addons/loaders/GLTFLoader.js',
    './locales/en.json', './locales/ar.json',
    './config/capacity.config.json',
    './worlds/magical-garden/world.json',
    './worlds/enchanted-forest/world.json',
    './assets/fonts/baloo2-latin-var.woff2',
    './assets/fonts/baloo-bhaijaan2-arabic-var.woff2',
    './src/core/session.js', './src/main.js', './src/camera/paperDetector.js',
    './src/imaging/backgroundRemoval.js', './src/world/worldEngine.js',
  ];
  for (const m of must) assert.ok(urls.includes(m), `precache missing ${m}`);
  assert.ok(urls.length >= 50, `precache too small: ${urls.length}`);
});
