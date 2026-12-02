/**
 * Doodle World — phone ⇄ screen protocol tests.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newScreenId, isValidScreenId, buildUploadUrl, parseUploadParams, cleanName,
  bytesToBase64, base64ToBytes, sniffImageMime, channelName,
} from '../app/src/remote/protocol.js';
import { decodeRow } from '../app/src/remote/inbox.js';

test('screen ids are 22-char url-safe secrets and unique', () => {
  const a = newScreenId(), b = newScreenId();
  assert.equal(a.length, 22);
  assert.ok(isValidScreenId(a));
  assert.notEqual(a, b);
  assert.ok(!isValidScreenId('short'));
  assert.ok(!isValidScreenId('x'.repeat(22) + '/'));
  assert.equal(channelName('doodle-world:', a), `doodle-world:${a}`);
});

test('QR url round-trips through the phone page parser', () => {
  const s = newScreenId();
  const url = buildUploadUrl({ base: 'https://dw-app.vortigate.com/index.html?x=1#y', screenId: s, worldId: 'outer-space', lang: 'ar' });
  assert.ok(url.startsWith('https://dw-app.vortigate.com/upload.html?'));
  const p = parseUploadParams(new URL(url).search);
  assert.deepEqual(p, { askName: true, screenId: s, worldId: 'outer-space', lang: 'ar' });
  const noName = parseUploadParams(new URL(buildUploadUrl({ base: 'https://a.b/', screenId: s, askName: false })).search);
  assert.equal(noName.askName, false);
  assert.equal(noName.worldId, null);
  // hostile input is rejected
  const bad = parseUploadParams('?s=<script>&w=../../etc&l=fr');
  assert.deepEqual(bad, { askName: true, screenId: null, worldId: null, lang: null });
});

test('names are cleaned and capped', () => {
  assert.equal(cleanName('  سارة   أحمد  '), 'سارة أحمد');
  assert.equal(cleanName('<b>Tom</b>'), 'bTom/b');
  assert.equal(cleanName(''), null);
  assert.equal(cleanName('x'.repeat(40)).length, 24);
  assert.equal(cleanName(null), null);
});

test('base64 is binary-safe for every length', () => {
  for (let n = 0; n < 40; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + n) & 255);
    const b64 = bytesToBase64(bytes);
    assert.equal(b64, Buffer.from(bytes).toString('base64'));
    assert.deepEqual(Array.from(base64ToBytes(b64)), Array.from(bytes));
  }
  assert.throws(() => base64ToBytes('ab$c'));
});

test('image sniffing accepts only WebP/PNG', () => {
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56]);
  const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0]);
  assert.equal(sniffImageMime(webp), 'image/webp');
  assert.equal(sniffImageMime(png), 'image/png');
  assert.equal(sniffImageMime(new TextEncoder().encode('<svg onload=alert(1)>')), null);
});

test('decodeRow validates rows from Supabase', () => {
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 9, 9, 9]);
  const row = { id: 'a', world_id: 'magical-garden', character_type: 'flyer', child_name: '  Lina ', image_b64: bytesToBase64(webp), created_at: '2026-12-02T10:00:00Z' };
  const d = decodeRow(row);
  assert.equal(d.type, 'flyer');
  assert.equal(d.name, 'Lina');
  assert.equal(d.blob.type, 'image/webp');
  assert.equal(d.blob.size, webp.length);
  assert.throws(() => decodeRow({ ...row, image_b64: bytesToBase64(new TextEncoder().encode('hello world!!')) }), /WebP\/PNG/);
  assert.throws(() => decodeRow({ ...row, image_b64: 'A'.repeat(3000) }, 1000), /too large/);
  assert.throws(() => decodeRow({ ...row, image_b64: null }), /missing/);
});
