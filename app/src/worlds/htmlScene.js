/**
 * Doodle World — "html-scene" builder (v1.2).
 *
 * Use a stand-alone three.js HTML page AS a world, without rewriting it:
 *
 *   worlds/<id>/scene.html                     ← the page exactly as you made it
 *   worlds/<id>/world.json → "environment": { "type": "procedural", "builder": "html-scene", "file": "scene.html" }
 *
 * At load time the page's <script type="module"> is run against the world's own scene:
 *   - new THREE.Scene()        → the world group (scene.background / fog go to the real scene)
 *   - new THREE.WebGLRenderer  → a stand-in; toneMapping / exposure / shadows are copied to the real renderer
 *   - PerspectiveCamera + OrbitControls → read once to set the world camera (no mouse orbit in the world)
 *   - requestAnimationFrame(animate) → animate() runs every frame inside the world loop (render() is a no-op)
 *   - document.body / getElementById / resize listeners → harmless stand-ins
 *
 * Requirements for the page: three.js r160 API, one <script type="module">, everything built in code
 * (CDN imports of 'three' and 'three/addons/…' are mapped to the vendored copy automatically).
 * v2.2: relative imports of a shared helper are allowed too (e.g. `import { makeKit } from '../_kit/kit.js'`):
 * the helper must not import three itself — pass THREE to it (see app/worlds/_kit/kit.js).
 * Only load pages YOU made — the code runs with the app's permissions.
 *
 * transformSceneSource() is pure and unit-tested (tests/htmlScene.test.mjs).
 */

const CONTROL_STUBS = new Set(['OrbitControls', 'MapControls', 'TrackballControls', 'FlyControls', 'FirstPersonControls', 'PointerLockControls']);

/** Map any three.js import URL to the vendored module ids. */
export function mapImportSource(src) {
  const s = String(src);
  // v2.2: a shared helper next to the worlds, e.g. '../_kit/kit.js' (same site only, .js files only).
  if (/^\.{1,2}\/[\w./-]+\.js$/.test(s) && !s.includes('//')) return { kind: 'local', path: s };
  const addon = s.match(/(?:examples\/jsm\/|three\/addons\/)(.+)$/);
  if (addon) return { kind: 'addon', path: addon[1].replace(/\?.*$/, '') };
  if (/(^three$)|three(@[\w.\-]+)?(\/build\/three\.module(\.min)?\.js)?(\?.*)?$/.test(s) || /three\.module/.test(s)) return { kind: 'three' };
  return { kind: 'unknown', path: s };
}

/**
 * Extract the module script of an HTML page and turn its imports into injectable names.
 * @returns {{ code:string, threeName:string, addons:Array<{names:Array<[string,string]>, path:string}>, problems:string[] }}
 */
export function transformSceneSource(html) {
  const problems = [];
  const scripts = [...String(html).matchAll(/<script\b[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  if (!scripts.length) return { code: '', threeName: 'THREE', addons: [], problems: ['no <script type="module"> found in the HTML file'] };
  let code = scripts.join('\n;\n');

  let threeName = 'THREE';
  const addons = [];
  const importRe = /^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm;
  code = code.replace(importRe, (_all, clause, src) => {
    const target = mapImportSource(src);
    const ns = clause.match(/^\*\s+as\s+([\w$]+)$/);
    const named = clause.match(/\{([\s\S]*)\}/);
    if (target.kind === 'three') {
      if (ns) { threeName = ns[1]; return ''; }
      if (named) {
        return named[1].split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
          const [orig, alias] = p.split(/\s+as\s+/).map((x) => x.trim());
          return `const ${alias || orig} = __THREE.${orig};`;
        }).join('\n');
      }
      problems.push(`unsupported import of three: ${clause}`);
      return '';
    }
    if (target.kind === 'addon' || target.kind === 'local') {
      const names = named
        ? named[1].split(',').map((p) => p.trim()).filter(Boolean).map((p) => { const [o, a] = p.split(/\s+as\s+/).map((x) => x.trim()); return [o, a || o]; })
        : ns ? [['*', ns[1]]] : [['default', clause.trim()]];
      addons.push({ names, path: target.path, local: target.kind === 'local' });
      return '';
    }
    problems.push(`import from "${src}" is not supported (only three.js and three/addons)`);
    return '';
  });
  if (/^\s*import\s/m.test(code)) problems.push('an import statement could not be converted');
  return { code, threeName, addons, problems };
}

/* ------------------------------------------------------------------ runtime */

function dummyElement() {
  const el = { style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, removeChild() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, textContent: '', innerHTML: '' };
  return el;
}

export async function buildHtmlScene(group, manifest, { THREE, renderer, url: fullUrl = null }) {
  const file = manifest.environment?.file || 'scene.html';
  // Story Mode stages pass their own URL (app/stories/<id>/stage.html).
  const url = fullUrl || `worlds/${manifest.id}/${file}`;
  const res = await fetch(url, { cache: 'force-cache' });
  if (!res.ok) throw new Error(`html-scene: ${url} (HTTP ${res.status})`);
  const { code, threeName, addons, problems } = transformSceneSource(await res.text());
  if (problems.length) throw new Error(`html-scene ${url}: ${problems.join(' · ')}`);

  const hostScene = group.parent; // the engine scene (worldGroup is added before builders run)
  const captured = { camera: null, controls: null };
  let frameFn = null;

  // --- stand-ins -----------------------------------------------------------
  class SceneProxy extends THREE.Group {
    constructor() { super(); return group; } // every "new Scene()" IS the world group
  }
  Object.defineProperty(group, 'background', { configurable: true, get: () => hostScene?.background, set: (v) => { if (hostScene) hostScene.background = v; } });
  Object.defineProperty(group, 'fog', { configurable: true, get: () => hostScene?.fog, set: (v) => { if (hostScene) hostScene.fog = v; } });
  Object.defineProperty(group, 'environment', { configurable: true, get: () => hostScene?.environment, set: (v) => { if (hostScene) hostScene.environment = v; } });

  class RendererStandIn {
    constructor() {
      this.domElement = document.createElement('canvas');
      this.shadowMap = renderer.shadowMap;           // shared: enabling shadows reaches the real renderer
      this.capabilities = renderer.capabilities;
    }
    set toneMapping(v) { renderer.toneMapping = v; } get toneMapping() { return renderer.toneMapping; }
    set toneMappingExposure(v) { renderer.toneMappingExposure = v; } get toneMappingExposure() { return renderer.toneMappingExposure; }
    set outputColorSpace(v) { renderer.outputColorSpace = v; } get outputColorSpace() { return renderer.outputColorSpace; }
    setSize() {} setPixelRatio() {} setClearColor() {} render() {} dispose() {} getPixelRatio() { return 1; }
  }

  class CameraCapture extends THREE.PerspectiveCamera {
    constructor(...a) { super(...a); if (!captured.camera) captured.camera = this; }
  }

  class ControlsStandIn {
    constructor(camera) { this.object = camera; this.target = new THREE.Vector3(); this.enabled = false; if (!captured.controls) captured.controls = this; }
    update() { return false; } dispose() {} addEventListener() {} removeEventListener() {} saveState() {} reset() {}
  }

  const threeShim = new Proxy(THREE, {
    get(t, k) {
      if (k === 'Scene') return SceneProxy;
      if (k === 'WebGLRenderer') return RendererStandIn;
      if (k === 'PerspectiveCamera') return CameraCapture;
      return Reflect.get(t, k);
    },
  });

  const body = dummyElement();
  const docShim = new Proxy(document, {
    get(t, k) {
      if (k === 'body') return body;
      if (k === 'getElementById' || k === 'querySelector') return () => dummyElement();
      if (k === 'querySelectorAll') return () => [];
      const v = Reflect.get(t, k);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  const winShim = new Proxy(window, {
    get(t, k) {
      if (k === 'addEventListener' || k === 'removeEventListener') return () => {};
      if (k === 'requestAnimationFrame') return rafShim;
      if (k === 'document') return docShim;
      const v = Reflect.get(t, k);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  function rafShim(fn) { frameFn = fn; return 1; }

  // --- addons --------------------------------------------------------------
  const injected = {};
  for (const { names, path, local } of addons) {
    const isControls = !local && (names.some(([orig]) => CONTROL_STUBS.has(orig)) || /controls\//i.test(path));
    let mod = null;
    if (local) {
      const abs = new URL(path, new URL(url, location.href));
      if (abs.origin !== location.origin) throw new Error(`html-scene: "${path}" must be on this site`);
      mod = await import(abs.href);
    } else if (!isControls) {
      try { mod = await import(`three/addons/${path}`); } catch (err) {
        throw new Error(`html-scene: addon "${path}" is not in app/vendor/three/addons/ — copy it from three.js r160 (examples/jsm/${path}).`);
      }
    }
    for (const [orig, alias] of names) {
      injected[alias] = isControls ? ControlsStandIn : orig === '*' ? mod : orig === 'default' ? mod.default : mod[orig];
    }
  }

  // --- run -----------------------------------------------------------------
  const params = [threeName, '__THREE', 'document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', 'self', 'globalThis', ...Object.keys(injected)];
  const args = [threeShim, threeShim, docShim, winShim, rafShim, () => {}, winShim, winShim, ...Object.values(injected)];
  const run = new Function(...params, `"use strict";\n${code}\n//# sourceURL=${url}`);
  run(...args);

  // Camera: what the page set up (camera position + OrbitControls target).
  let camera = null;
  if (captured.camera) {
    const p = captured.camera.position;
    const tgt = captured.controls?.target || new THREE.Vector3(0, 0, 0).applyQuaternion(captured.camera.quaternion);
    camera = { position: [p.x, p.y, p.z], target: [tgt.x, tgt.y, tgt.z], fov: captured.camera.fov, far: captured.camera.far };
  }

  return {
    camera: manifest.environment?.useSceneCamera === false ? null : camera,
    update: () => { const fn = frameFn; frameFn = null; if (fn) fn(performance.now()); },
    disposables: [],
  };
}
