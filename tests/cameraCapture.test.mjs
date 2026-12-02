import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraManager } from '../app/src/camera/cameraManager.js';

/* ---- minimal browser stubs ---- */
const makeStream = (settings = { width: 4032, height: 3024, frameRate: 30 }) => {
  const track = { getSettings: () => settings, addEventListener() {}, stop() {} };
  return { getVideoTracks: () => [track], getTracks: () => [track], _track: track };
};

function setup({ gum, photoBlobSize, takePhotoFails = false, caps = { imageWidth: { max: 4000 }, imageHeight: { max: 3000 } }, video = { videoWidth: 4032, videoHeight: 3024 } } = {}) {
  const calls = { gum: [], takePhoto: 0, takePhotoOpts: null };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async (c) => { calls.gum.push(c.video); return gum ? gum(c.video, calls.gum.length) : makeStream(); },
        enumerateDevices: async () => [],
      },
    },
  });
  globalThis.document = {
    createElement: () => {
      const c = { width: 0, height: 0 };
      c.getContext = () => ({
        drawImage() {},
        getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(4) }),
      });
      return c;
    },
  };
  if (photoBlobSize) {
    globalThis.ImageCapture = class {
      constructor(track) { this.track = track; }
      async getPhotoCapabilities() { return caps; }
      async takePhoto(opts) { calls.takePhoto++; calls.takePhotoOpts = opts; if (takePhotoFails) throw new Error('boom'); return { size: 1 }; }
    };
    globalThis.createImageBitmap = async () => ({ width: photoBlobSize[0], height: photoBlobSize[1], close() {} });
  } else {
    delete globalThis.ImageCapture;
  }
  const cam = new CameraManager();
  const videoEl = { ...video, srcObject: null, play: async () => {} };
  cam.attachVideo(videoEl);
  return { cam, calls, videoEl };
}
const teardown = () => {
  delete globalThis.document; delete globalThis.ImageCapture; delete globalThis.createImageBitmap;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: undefined });
};

test('the camera asks for phone-photo size by default: 4032×3024, 4:3', async () => {
  const { cam, calls } = setup();
  await cam.start();
  const v = calls.gum[0];
  assert.equal(v.width.ideal, 4032);
  assert.equal(v.height.ideal, 3024);
  assert.ok(Math.abs(v.aspectRatio.ideal - 4 / 3) < 1e-9);
  assert.equal(v.facingMode, 'environment');
  teardown();
});

test('a driver that rejects huge requests steps down the ladder until one works', async () => {
  const { cam, calls } = setup({
    gum: (v) => {
      if (v.width.ideal > 2000) { const e = new Error('too big'); e.name = 'OverconstrainedError'; throw e; }
      return makeStream({ width: v.width.ideal, height: v.height.ideal });
    },
  });
  const info = await cam.start();
  const widths = [...new Set(calls.gum.map((v) => v.width.ideal))];
  assert.deepEqual(widths, [4032, 2592, 1920]);
  assert.equal(info.settings.width, 1920);
  teardown();
});

test('permission denial stops immediately (no pointless retries) and maps to the bilingual code', async () => {
  const { cam, calls } = setup({ gum: () => { const e = new Error('no'); e.name = 'NotAllowedError'; throw e; } });
  await assert.rejects(cam.start(), (err) => err.code === 'CAMERA_PERMISSION_DENIED');
  assert.equal(calls.gum.length, 1);
  teardown();
});

test('a selected device is requested exactly, with the same phone-size ideal', async () => {
  const { cam, calls } = setup();
  await cam.start({ deviceId: 'abc' });
  assert.deepEqual(calls.gum[0].deviceId, { exact: 'abc' });
  assert.equal(calls.gum[0].width.ideal, 4032);
  teardown();
});

test('grabPhoto uses takePhoto at sensor size when the still matches the preview aspect', async () => {
  const { cam, calls } = setup({ photoBlobSize: [4000, 3000] });
  await cam.start();
  const shot = await cam.grabPhoto({ maxSide: 4032 });
  assert.equal(shot.source, 'photo');
  assert.equal(shot.imageData.width, 4000);
  assert.equal(shot.imageData.height, 3000);
  assert.equal(calls.takePhoto, 1);
  assert.deepEqual(calls.takePhotoOpts, { imageWidth: 4000, imageHeight: 3000 });
  teardown();
});

test('photos larger than maxSide are scaled down; aspect is preserved', async () => {
  const { cam } = setup({ photoBlobSize: [6000, 4500], caps: { imageWidth: { max: 6000 }, imageHeight: { max: 4500 } } });
  await cam.start();
  const shot = await cam.grabPhoto({ maxSide: 3000 });
  assert.equal(shot.source, 'photo');
  assert.equal(shot.imageData.width, 3000);
  assert.equal(shot.imageData.height, 2250);
  teardown();
});

test('a still with a different aspect/orientation than the preview falls back to the video frame', async () => {
  const { cam } = setup({ photoBlobSize: [3000, 4000] }); // portrait photo, landscape preview
  await cam.start();
  const shot = await cam.grabPhoto();
  assert.equal(shot.source, 'frame');
  assert.equal(shot.imageData.width, 4032);
  teardown();
});

test("stillCapture:'frame' never calls takePhoto", async () => {
  const { cam, calls } = setup({ photoBlobSize: [4000, 3000] });
  await cam.start();
  const shot = await cam.grabPhoto({ stillCapture: 'frame' });
  assert.equal(shot.source, 'frame');
  assert.equal(calls.takePhoto, 0);
  teardown();
});

test('takePhoto failure falls back to the video frame instead of losing the capture', async () => {
  const { cam, calls } = setup({ photoBlobSize: [4000, 3000], takePhotoFails: true });
  await cam.start();
  const shot = await cam.grabPhoto();
  assert.equal(shot.source, 'frame');
  assert.equal(calls.takePhoto, 1);
  teardown();
});

test('browsers without ImageCapture use the (phone-size) video frame', async () => {
  const { cam } = setup();
  await cam.start();
  const shot = await cam.grabPhoto();
  assert.equal(shot.source, 'frame');
  assert.equal(shot.imageData.height, 3024);
  teardown();
});
