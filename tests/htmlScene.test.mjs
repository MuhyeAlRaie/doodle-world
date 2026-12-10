/**
 * Doodle World v1.2 — stand-alone three.js HTML pages used as worlds ("html-scene").
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSceneSource, mapImportSource } from '../app/src/worlds/htmlScene.js';

const appRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'app');

test('imports from CDNs map to the vendored three.js', () => {
  assert.equal(mapImportSource('three').kind, 'three');
  assert.equal(mapImportSource('https://esm.sh/three@0.160.0').kind, 'three');
  assert.equal(mapImportSource('https://unpkg.com/three@0.160.0/build/three.module.js').kind, 'three');
  assert.deepEqual(mapImportSource('https://esm.sh/three@0.160.0/examples/jsm/controls/OrbitControls.js'), { kind: 'addon', path: 'controls/OrbitControls.js' });
  assert.deepEqual(mapImportSource('three/addons/loaders/GLTFLoader.js'), { kind: 'addon', path: 'loaders/GLTFLoader.js' });
});

test('module script is extracted and imports are removed', () => {
  const html = `<script type="importmap">{}</script><script type="module">
import * as T from 'three';
import { OrbitControls as OC } from 'three/addons/controls/OrbitControls.js';
const s = new T.Scene();
</script>`;
  const r = transformSceneSource(html);
  assert.deepEqual(r.problems, []);
  assert.equal(r.threeName, 'T');
  assert.deepEqual(r.addons, [{ names: [['OrbitControls', 'OC']], path: 'controls/OrbitControls.js', local: false }]);
  assert.ok(!/import/.test(r.code));
  assert.ok(r.code.includes('new T.Scene()'));
});

test('v2.2: a shared kit next to the worlds can be imported, foreign sites cannot', () => {
  assert.deepEqual(mapImportSource('../_kit/kit.js'), { kind: 'local', path: '../_kit/kit.js' });
  const r = transformSceneSource(`<script type="module">import * as THREE from 'three';\nimport { makeKit } from '../_kit/kit.js';\nconst K = makeKit(THREE);</script>`);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.addons, [{ names: [['makeKit', 'makeKit']], path: '../_kit/kit.js', local: true }]);
  assert.equal(mapImportSource('//evil.example/x.js').kind, 'unknown');
  assert.equal(mapImportSource('../x.mjs').kind, 'unknown');
});

test('pages without a module script or with foreign imports are rejected', () => {
  assert.ok(transformSceneSource('<html><body>hi</body></html>').problems.length);
  assert.ok(transformSceneSource(`<script type="module">import x from 'https://evil.example/x.js';</script>`).problems.length);
});

test('every html-scene world has its scene file and it converts cleanly', () => {
  const ids = JSON.parse(readFileSync(join(appRoot, 'worlds/index.json'), 'utf8')).worlds;
  for (const id of ids) {
    const m = JSON.parse(readFileSync(join(appRoot, `worlds/${id}/world.json`), 'utf8'));
    if (m.environment?.builder !== 'html-scene') continue;
    const file = join(appRoot, `worlds/${id}/${m.environment.file || 'scene.html'}`);
    assert.ok(existsSync(file), `${id}: missing ${file}`);
    const r = transformSceneSource(readFileSync(file, 'utf8'));
    assert.deepEqual(r.problems, [], `${id}: ${r.problems.join(', ')}`);
    assert.equal(m.lighting.ambient, false, `${id}: lighting.ambient must be false (the page brings its own lights)`);
  }
});
