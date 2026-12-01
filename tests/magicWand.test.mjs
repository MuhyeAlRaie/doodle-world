import test from 'node:test';
import assert from 'node:assert/strict';
import { wandSelect, applyWand } from '../app/src/imaging/magicWand.js';
import { ManualEditor } from '../app/src/imaging/manualEditor.js';

const PAPER = [246, 244, 240];
const W = 100, H = 80;
const make = (fn) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = fn(x, y); const i = (y * W + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width: W, height: H };
};
const a = (buf, x, y) => buf.data[(y * W + x) * 4 + 3];
const RED = [220, 60, 50];
const ringOnly = (x, y) => { const d = Math.hypot(x - 50, y - 40); return d >= 26 && d <= 31; };
// A red outline with a WHITE interior on white paper.
const faceScene = () => make((x, y) => (ringOnly(x, y) ? RED : PAPER));

test('wand (remove, contiguous) clears the connected paper but not the enclosed white interior', () => {
  const buf = faceScene();
  const sel = wandSelect(buf, 3, 3, { tolerance: 20 });
  assert.ok(sel.count > 3000);
  applyWand(buf, sel, 'remove');
  assert.equal(a(buf, 3, 3), 0, 'outside paper removed');
  assert.equal(a(buf, 50, 40), 255, 'enclosed interior untouched (not connected)');
  assert.equal(a(buf, 50, 40 - 28), 255, 'outline untouched');
});

test('contiguous:false also removes the disconnected interior', () => {
  const buf = faceScene();
  applyWand(buf, wandSelect(buf, 3, 3, { tolerance: 20, contiguous: false }), 'remove');
  assert.equal(a(buf, 3, 3), 0);
  assert.equal(a(buf, 50, 40), 0, 'same-colour area elsewhere removed too');
  assert.equal(a(buf, 50, 40 - 28), 255, 'outline kept');
});

test('tolerance controls how different a colour may be', () => {
  // Paper with a slightly darker band (a soft shadow).
  const buf = make((x, y) => (x > 60 ? [226, 224, 220] : PAPER));
  const low = wandSelect(buf, 5, 5, { tolerance: 3 });
  const high = wandSelect(buf, 5, 5, { tolerance: 30 });
  assert.ok(high.count > low.count, `low=${low.count} high=${high.count}`);
  assert.equal(low.weights[5 * W + 90], 0, 'shadow band not selected at low tolerance');
  assert.equal(high.weights[5 * W + 90], 255, 'shadow band selected at high tolerance');
});

test('soft edge: colours just above the tolerance are partially removed', () => {
  const buf = make((x) => (x < 50 ? PAPER : [PAPER[0] - 40, PAPER[1] - 40, PAPER[2] - 40]));
  const sel = wandSelect(buf, 5, 5, { tolerance: 8, contiguous: false, softness: 20 });
  const w = sel.weights[5 * W + 75];
  assert.ok(w > 0 && w < 255, `edge weight ${w}`);
});

test("'keep' removes everything except the selection", () => {
  const buf = make((x, y) => (Math.hypot(x - 50, y - 40) < 20 ? [40, 140, 70] : PAPER));
  applyWand(buf, wandSelect(buf, 50, 40, { tolerance: 20 }), 'keep');
  assert.equal(a(buf, 50, 40), 255);
  assert.equal(a(buf, 3, 3), 0);
});

test("'restore' brings erased pixels back", () => {
  const buf = faceScene();
  applyWand(buf, wandSelect(buf, 3, 3, { tolerance: 20 }), 'remove');
  assert.equal(a(buf, 3, 3), 0);
  applyWand(buf, wandSelect(buf, 3, 3, { tolerance: 20 }), 'restore');
  assert.equal(a(buf, 3, 3), 255);
});

test('the wand reads RGB, so it works on an already cut-out (alpha 0) pixel', () => {
  const buf = faceScene();
  for (let i = 3; i < buf.data.length; i += 4) buf.data[i] = 0; // fully transparent
  const sel = wandSelect(buf, 3, 3, { tolerance: 20 });
  applyWand(buf, sel, 'restore');
  assert.equal(a(buf, 3, 3), 255);
  assert.equal(a(buf, 50, 40), 0, 'not connected → still transparent');
});

test('clicks outside the image select nothing', () => {
  assert.equal(wandSelect(faceScene(), -5, 10), null);
  assert.equal(wandSelect(faceScene(), 10, 9999), null);
});

test('ManualEditor.magicWand is undoable', () => {
  const ed = new ManualEditor();
  ed.load(faceScene());
  const changed = ed.magicWand(3, 3, { tolerance: 20, action: 'remove' });
  assert.ok(changed > 3000);
  assert.equal(a(ed.current, 3, 3), 0);
  ed.undo();
  assert.equal(a(ed.current, 3, 3), 255);
  ed.redo();
  assert.equal(a(ed.current, 3, 3), 0);
});

test('performance: wand on a 1400×1000 image is interactive', () => {
  const w = 1400, h = 1000;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = 246; data[i * 4 + 1] = 244; data[i * 4 + 2] = 240; data[i * 4 + 3] = 255; }
  const buf = { data, width: w, height: h };
  wandSelect(buf, 5, 5, { tolerance: 20 }); // warms the LAB cache
  const t0 = performance.now();
  const sel = wandSelect(buf, 10, 10, { tolerance: 25 });
  const ms = performance.now() - t0;
  assert.equal(sel.count, w * h);
  assert.ok(ms < 800, `second click took ${ms.toFixed(0)}ms`);
});
