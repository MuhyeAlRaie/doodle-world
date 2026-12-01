import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMlMask, removeBackgroundML, loadMl, warmUp, resolvePublicPath,
  _setLoaderForTests, _setDecoderForTests, ML_DEFAULTS,
} from '../app/src/imaging/mlRemoval.js';
import { runRemoval } from '../app/src/imaging/removalEngine.js';

const PAPER = [246, 244, 240];
const W = 80, H = 60;
const makePixels = (fn) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = fn(x, y); const i = (y * W + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width: W, height: H };
};
const ring = (x, y) => { const d = Math.hypot(x - 40, y - 30); return d >= 18 && d <= 24; };
const disc = (x, y) => Math.hypot(x - 40, y - 30) < 24;
const matteOf = (fn) => { const m = new Uint8ClampedArray(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[y * W + x] = fn(x, y) ? 255 : 0; return m; };
const alphaAt = (res, x, y) => res.data[(y * W + x) * 4 + 3];

test('defaults select the isnet_quint8 model and offline publicPath', () => {
  assert.equal(ML_DEFAULTS.model, 'isnet_quint8');
  assert.equal(ML_DEFAULTS.device, 'cpu');
  assert.ok(resolvePublicPath({}).endsWith('/vendor/imgly/data/'));
  assert.equal(resolvePublicPath({ publicPath: 'https://x.test/a' }), 'https://x.test/a/');
});

test('applyMlMask keeps original RGB, uses the matte for alpha', () => {
  const px = makePixels((x, y) => (disc(x, y) ? [200, 60, 50] : PAPER));
  const res = applyMlMask(px, matteOf(disc));
  assert.deepEqual([...res.data.slice((30 * W + 40) * 4, (30 * W + 40) * 4 + 3)], [200, 60, 50]);
  assert.equal(alphaAt(res, 40, 30), 255);
  assert.equal(alphaAt(res, 2, 2), 0);
  assert.equal(res.metrics.engine, 'ml');
  assert.ok(res.metrics.foregroundRatio > 0.3);
});

test('matte is sharpened: low values vanish, high values become opaque', () => {
  const px = makePixels(() => PAPER);
  const m = new Uint8ClampedArray(W * H).fill(0);
  m[100] = 10; m[101] = 120; m[102] = 240;
  const res = applyMlMask(px, m, { minSpeckArea: 0 });
  assert.equal(res.data[100 * 4 + 3], 0);
  assert.ok(res.data[101 * 4 + 3] > 60 && res.data[101 * 4 + 3] < 200);
  assert.equal(res.data[102 * 4 + 3], 255);
});

test('fillHoles: the inside of an outline becomes solid; the outside stays transparent', () => {
  const px = makePixels(() => PAPER);
  const res = applyMlMask(px, matteOf(ring));
  assert.equal(alphaAt(res, 40, 30), 255, 'white face is filled');
  assert.equal(alphaAt(res, 2, 2), 0);
  assert.ok(res.metrics.holesFilled > 0);
});

test('fillHoles:false keeps the hole transparent (cut-out)', () => {
  const px = makePixels(() => PAPER);
  const res = applyMlMask(px, matteOf(ring), { fillHoles: false });
  assert.equal(alphaAt(res, 40, 30), 0);
});

test('page-sized enclosed areas are not filled (maxEnclosedFraction)', () => {
  const px = makePixels(() => PAPER);
  const frame = (x, y) => x < 2 || y < 2 || x >= W - 2 || y >= H - 2;
  // Matte border touching the image edge encloses ~90 % of the image.
  const border = (x, y) => (x === 3 || x === W - 4 || y === 3 || y === H - 4) && x >= 3 && x <= W - 4 && y >= 3 && y <= H - 4;
  const res = applyMlMask(px, matteOf(border), { maxEnclosedFraction: 0.5 });
  assert.equal(alphaAt(res, 40, 30), 0);
  const filled = applyMlMask(px, matteOf(border));
  assert.equal(alphaAt(filled, 40, 30), 255);
  assert.ok(frame(0, 0));
});

test('removeBackgroundML calls the library with model isnet_quint8, local publicPath, PNG output', async () => {
  let seen = null;
  _setLoaderForTests(async () => ({
    removeBackground: async (img, cfg) => { seen = { img, cfg }; return { fake: 'blob' }; },
  }));
  _setDecoderForTests(async () => matteOf(disc));
  const px = makePixels((x, y) => (disc(x, y) ? [200, 60, 50] : PAPER));
  const res = await removeBackgroundML(px);
  assert.equal(seen.cfg.model, 'isnet_quint8');
  assert.equal(seen.cfg.device, 'cpu');
  assert.ok(seen.cfg.publicPath.endsWith('/vendor/imgly/data/'));
  assert.equal(seen.cfg.output.format, 'image/png');
  assert.equal(seen.img.width, W);
  assert.equal(res.metrics.engine, 'ml');
  assert.equal(res.metrics.model, 'isnet_quint8');
  assert.equal(alphaAt(res, 40, 30), 255);
  _setLoaderForTests(null); _setDecoderForTests(null);
});

test('a missing engine fails once and is remembered (no repeated network probes)', async () => {
  let calls = 0;
  _setLoaderForTests(async () => { calls++; throw new Error('404 imgly.bundle.js'); });
  await assert.rejects(loadMl());
  await assert.rejects(loadMl());
  assert.equal(calls, 1);
  assert.equal(await warmUp(), false);
  _setLoaderForTests(null);
});

test('warmUp preloads the model with the configured settings', async () => {
  let preloadCfg = null;
  _setLoaderForTests(async () => ({ removeBackground: async () => null, preload: async (c) => { preloadCfg = c; } }));
  assert.equal(await warmUp({ model: 'isnet_quint8' }), true);
  assert.equal(preloadCfg.model, 'isnet_quint8');
  assert.equal(await warmUp({ engine: 'lab' }), false);
  _setLoaderForTests(null);
});

/* ---------- engine selection + fallback ---------- */

const drawing = () => makePixels((x, y) => (disc(x, y) ? [220, 70, 60] : PAPER));

test("runRemoval: engine 'lab' never touches the model", async () => {
  let loaded = false;
  _setLoaderForTests(async () => { loaded = true; return { removeBackground: async () => null }; });
  const { engine, fallbackReason, result } = await runRemoval(drawing(), { ml: { engine: 'lab' } });
  assert.equal(engine, 'lab'); assert.equal(fallbackReason, 'engine-lab'); assert.equal(loaded, false);
  assert.equal(result.metrics.engine, 'lab');
  _setLoaderForTests(null);
});

test('runRemoval: model not vendored → flood-fill fallback (still a good cut-out)', async () => {
  _setLoaderForTests(async () => { throw new Error('not found'); });
  const { engine, fallbackReason, result } = await runRemoval(drawing());
  assert.equal(engine, 'lab'); assert.equal(fallbackReason, 'ml-unavailable');
  assert.ok(result.metrics.foregroundRatio > 0.2 && result.metrics.foregroundRatio < 0.5);
  _setLoaderForTests(null);
});

test('runRemoval: model available → neural result is used', async () => {
  _setLoaderForTests(async () => ({ removeBackground: async () => ({}) }));
  _setDecoderForTests(async () => matteOf(disc));
  const { engine, fallbackReason, result } = await runRemoval(drawing());
  assert.equal(engine, 'ml'); assert.equal(fallbackReason, null);
  assert.equal(result.metrics.model, 'isnet_quint8');
  _setLoaderForTests(null); _setDecoderForTests(null);
});

test('runRemoval: an empty neural matte fails the quality gate → flood-fill takes over', async () => {
  _setLoaderForTests(async () => ({ removeBackground: async () => ({}) }));
  _setDecoderForTests(async () => new Uint8ClampedArray(W * H)); // model found nothing
  const { engine, fallbackReason, result } = await runRemoval(drawing());
  assert.equal(engine, 'lab'); assert.equal(fallbackReason, 'ml-quality');
  assert.ok(result.metrics.foregroundRatio > 0.2);
  _setLoaderForTests(null); _setDecoderForTests(null);
});
