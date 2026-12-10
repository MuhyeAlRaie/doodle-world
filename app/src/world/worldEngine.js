/**
 * Doodle World — 3D world engine (spec §10).
 * Browser-based rendering (three.js, vendored locally for offline operation).
 * Supports GLB/GLTF environments, manifest-driven lighting/camera, character
 * boundaries, procedural builder fallback, stable long-session render loop.
 *
 * Children's drawings remain 2D transparent sprites (billboards) — never 3D
 * models (spec §7.4, §27 rule 8).
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { resolveEnvironment } from './worldLoader.js';
import { logDiagnostic } from '../core/errors.js';
import { emit } from '../core/events.js';
import { PerformanceManager } from './performance.js';

const BUILDERS = new Map(); // name → (scene, manifest) => { update?, dispose? }

export function registerBuilder(name, fn) {
  BUILDERS.set(name, fn);
}

export class WorldEngine {
  constructor(container, { quality = 'auto' } = {}) {
    this.container = container;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.clock = new THREE.Clock();
    this.running = false;
    this.manifest = null;
    this.worldGroup = null;
    this.worldUpdate = null;
    this.worldDisposables = [];
    this.frameCount = 0;
    this.quality = quality;
    this._onResize = this._resize.bind(this);
  }

  async init() {
    // Automatic quality: tier by device, pixel budget, live fps adaptation (performance.js).
    this.perf = new PerformanceManager({ quality: this.quality });
    this.renderer = new THREE.WebGLRenderer(this.perf.rendererOptions());
    const w0 = this.container.clientWidth || 960, h0 = this.container.clientHeight || 540;
    this.renderer.setPixelRatio(this.perf.pixelRatio(w0, h0));
    this.renderer.setSize(w0, h0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.perf.attach(this.renderer); // shadows on/off + type for the tier
    this.perf.onScaleChange = () => this._resize();
    this.renderer.domElement.setAttribute('aria-label', 'world-canvas');
    this.renderer.domElement.classList.add('world-canvas');
    this.container.appendChild(this.renderer.domElement);
    window.addEventListener('resize', this._onResize);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 200);
    return this;
  }

  /** Load a world manifest: environment, lighting, camera, boundaries. */
  async loadWorld(manifest) {
    this.disposeWorld();
    this.manifest = manifest;

    // Scene atmosphere from manifest.
    const L = manifest.lighting || {};
    this.scene.background = new THREE.Color(L.background || '#87CEEB');
    if (L.fog) {
      this.scene.fog = new THREE.Fog(new THREE.Color(L.fog.color || L.background || '#ffffff'), L.fog.near ?? 10, L.fog.far ?? 60);
    } else {
      this.scene.fog = null;
    }

    // Lights (spec §10 — lighting configuration from world.json).
    const lightGroup = new THREE.Group();
    lightGroup.name = 'lights';
    if (L.ambient !== false) {
      lightGroup.add(new THREE.AmbientLight(new THREE.Color(L.ambient?.color || '#ffffff'), L.ambient?.intensity ?? 0.7));
    }
    if (L.hemisphere) {
      lightGroup.add(new THREE.HemisphereLight(new THREE.Color(L.hemisphere.sky || '#bfe3ff'), new THREE.Color(L.hemisphere.ground || '#5a4a3a'), L.hemisphere.intensity ?? 0.6));
    }
    if (L.directional !== false) {
      const dir = new THREE.DirectionalLight(new THREE.Color(L.directional?.color || '#ffffff'), L.directional?.intensity ?? 1.1);
      const p = L.directional?.position || [5, 10, 5];
      dir.position.set(p[0], p[1], p[2]);
      if (L.directional?.shadows !== false) {
        dir.castShadow = true;
        dir.shadow.mapSize.set(1024, 1024);
        dir.shadow.camera.left = -20; dir.shadow.camera.right = 20;
        dir.shadow.camera.top = 20; dir.shadow.camera.bottom = -20;
      }
      lightGroup.add(dir);
    }
    this.scene.add(lightGroup);

    // Camera from manifest.
    const C = manifest.camera || {};
    const pos = C.position || [0, 4, 10];
    this.camera.fov = C.fov || 55;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    const target = C.target || [0, 1, 0];
    this.camera.lookAt(new THREE.Vector3(...target));
    this.camera.updateProjectionMatrix();

    // World content: procedural builder or GLB.
    this.worldGroup = new THREE.Group();
    this.worldGroup.name = 'world';
    this.scene.add(this.worldGroup);

    const env = resolveEnvironment(manifest);
    if (env.type === 'glb') {
      await this._loadGlb(env.url);
    } else {
      const builder = BUILDERS.get(env.builder);
      if (!builder) throw new Error(`Unknown procedural builder: ${env.builder}`);
      const built = await builder(this.worldGroup, manifest, { THREE, renderer: this.renderer });
      this.worldUpdate = built?.update || null;
      // A builder may bring its own camera (html-scene worlds use the page's camera).
      if (built?.camera) {
        const c = built.camera;
        if (c.fov) this.camera.fov = c.fov;
        if (c.far) this.camera.far = Math.max(this.camera.far, c.far);
        this.camera.position.set(c.position[0], c.position[1], c.position[2]);
        this.camera.lookAt(new THREE.Vector3(...c.target));
        this.camera.updateProjectionMatrix();
      }
      this.worldDisposables.push(...(built?.disposables || []));
    }

    // Tune the freshly built world for this device (shadow size, particles, …).
    this.perf.applyScene(this.scene);
    this.perf.warmup();
    logDiagnostic('info', 'worldEngine', `World loaded: ${manifest.id} (${env.type}) · quality ${this.perf.tierName}`);
    return this;
  }

  _loadGlb(url) {
    return new Promise((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.load(url, (gltf) => {
        gltf.scene.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        this.worldGroup.add(gltf.scene);
        resolve();
      }, undefined, (err) => reject(Object.assign(new Error(`GLB load failed: ${url}`), { cause: err })));
    });
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const loop = (now) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      now = now || performance.now();
      if (!this.perf.shouldRender(now)) return; // weak devices: steady ~30 fps
      this.perf.sample(now);
      const dt = Math.min(0.05, this.clock.getDelta()); // clamp long frame hitches
      const t = this.clock.elapsedTime;
      const view = this._override;
      // While Story Mode shows its stage the hidden world's scenery does not need animating.
      if (!view) this.worldUpdate?.(t, dt);
      this._tickCallbacks?.forEach?.((cb) => cb(dt, t));
      this.renderer.render(view?.scene || this.scene, view?.camera || this.camera);
      this.frameCount++;
      if (this.frameCount === 1) emit('engine:firstFrame', {});
      emit('engine:frame', { dt, t, frame: this.frameCount });
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }

  /**
   * Show another scene instead of the world (Story Mode). Pass null to return to the world.
   * @param {{scene:THREE.Scene, camera:THREE.PerspectiveCamera}|null} view
   */
  setRenderOverride(view) {
    if (this._override?.scene && this._override.scene !== view?.scene) this.perf.forgetScene(this._override.scene);
    this._override = view || null;
    if (view?.scene) this.perf.applyScene(view.scene);
    else this.perf.applyRenderer();
    this.perf.warmup();
    this._resize();
  }

  /** Register a per-frame callback (used by CharacterManager). */
  onFrame(cb) {
    this._tickCallbacks = this._tickCallbacks || new Set();
    this._tickCallbacks.add(cb);
    return () => this._tickCallbacks.delete(cb);
  }

  _resize() {
    if (!this.renderer || !this.container) return;
    const w = this.container.clientWidth || 960;
    const h = this.container.clientHeight || 540;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this._override?.camera) {
      this._override.camera.aspect = w / h;
      this._override.camera.updateProjectionMatrix();
    }
    this.renderer.setPixelRatio(this.perf.pixelRatio(w, h));
    this.renderer.setSize(w, h);
  }

  disposeWorld() {
    this.worldUpdate = null;
    if (this.worldGroup) {
      this.worldGroup.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose?.();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            for (const key of Object.keys(m)) {
              const v = m[key];
              if (v && v.isTexture) v.dispose?.();
            }
            m.dispose?.();
          }
        }
      });
      this.scene.remove(this.worldGroup);
      this.worldGroup = null;
    }
    for (const d of this.worldDisposables) d?.dispose?.();
    this.worldDisposables = [];
    this.manifest = null;
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    this.disposeWorld();
    this.perf?.dispose();
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentElement) {
      this.renderer.domElement.parentElement.removeChild(this.renderer.domElement);
    }
    this.renderer = null;
    this.scene = null;
    this.camera = null;
  }
}
