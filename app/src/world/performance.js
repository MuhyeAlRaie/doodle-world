/**
 * Doodle World — automatic performance / quality manager.
 *
 * One build runs smoothly on weak laptops, office PCs, gaming PCs and big 4K
 * interactive screens (which usually pair a huge resolution with a weak GPU):
 *
 *   1. Detect a starting tier (low / medium / high) from the GPU name, CPU cores,
 *      memory and screen size — before the renderer is created (antialias is fixed then).
 *   2. Cap the number of pixels actually rendered (a 4K board renders ~1080p and
 *      the browser upscales it — children cannot tell, the GPU can).
 *   3. Watch the real frame rate and adapt while running: lower the render scale
 *      first, then turn off shadows / thin out particles; raise the scale back
 *      when there is headroom.
 *   4. Remember what worked on this device (localStorage) so the next launch
 *      starts at the right level straight away.
 *
 * Every world and story stage is adjusted automatically after it loads
 * (shadow size/type, Points draw range, large InstancedMesh counts) — the
 * scene.html files do not need to change. New scenes may also read
 * `window.DW_QUALITY` ({ tier, particles }) to build fewer objects on weak devices.
 *
 * Overrides: config experience.visualEffects.quality = "auto" | "low" | "medium" | "high",
 * or URL ?quality=low|medium|high . Add ?fps=1 to show a small live FPS badge.
 *
 * Pure helpers (detectTier, computePixelRatio, nextScale) are unit-tested in
 * tests/performance.test.mjs.
 */

export const TIERS = {
  low: {
    maxPixelRatio: 1, maxPixels: 1280 * 720, minScale: 0.6,
    antialias: false, shadows: false, shadowMapSize: 512, shadowType: 'basic',
    particles: 0.4, bigInstances: 0.5, targetFps: 30,
  },
  medium: {
    maxPixelRatio: 1.25, maxPixels: 1920 * 1080, minScale: 0.65,
    antialias: false, shadows: true, shadowMapSize: 1024, shadowType: 'pcf',
    particles: 0.7, bigInstances: 0.8, targetFps: 60,
  },
  high: {
    maxPixelRatio: 2, maxPixels: 2560 * 1440, minScale: 0.7,
    antialias: true, shadows: true, shadowMapSize: 2048, shadowType: 'pcfsoft',
    particles: 1, bigInstances: 1, targetFps: 60,
  },
};
const ORDER = ['low', 'medium', 'high'];
const STORE_KEY = 'dw.perf.v1';

/* ------------------------------------------------------------------ pure */

const SOFTWARE_GPU = /swiftshader|llvmpipe|software|basic render|microsoft basic|mesa offscreen/i;
const WEAK_GPU = /mali|adreno \(?tm\)? ?[1-5]\d\d\b|powervr|videocore|intel.*((?<!u)hd graphics( [2-6]\d\d\d?)?\b|uhd graphics 6\d\d|gma)|intel\(r\) hd|apple a(9|1[0-2])\b|geforce (gt|mx) ?\d|radeon r[2-5]/i;
const STRONG_GPU = /rtx|gtx (9[7-8]0|10[6-8]0|16\d0)|radeon rx ?(5[5-9]|[6-9]\d)\d\d|radeon pro|apple m[1-9]|arc a\d|quadro|nvidia a\d{3,4}|titan/i;

/**
 * Pick a starting tier from what the browser tells us.
 * @param {{gpu?:string, cores?:number, memory?:number, screenPixels?:number, touchOnly?:boolean}} info
 * @returns {'low'|'medium'|'high'}
 */
export function detectTier({ gpu = '', cores = 4, memory = 4, screenPixels = 1920 * 1080, touchOnly = false } = {}) {
  const g = String(gpu);
  if (SOFTWARE_GPU.test(g)) return 'low';
  let score = 1; // medium
  if (STRONG_GPU.test(g)) score += 1;
  else if (WEAK_GPU.test(g)) score -= 1;
  if (cores && cores <= 2) score -= 1;
  if (memory && memory <= 2) score -= 1;
  if (STRONG_GPU.test(g) && memory && memory >= 8 && cores >= 6) score = Math.max(score, 2);
  // Big touch screens / Android boards: lots of pixels on an embedded GPU.
  if (touchOnly && !STRONG_GPU.test(g)) score -= 1;
  // Unknown GPU on a very large screen: be careful, it can still climb back up.
  if (!g && screenPixels > 3_500_000) score -= 1;
  return ORDER[Math.max(0, Math.min(2, score))];
}

/**
 * Device pixel ratio to render with, so the drawing buffer stays under the tier's pixel budget.
 * @param {{dpr:number, cssWidth:number, cssHeight:number, tier:object, scale:number}} o
 */
export function computePixelRatio({ dpr = 1, cssWidth = 1280, cssHeight = 720, tier = TIERS.medium, scale = 1 }) {
  const css = Math.max(1, cssWidth * cssHeight);
  const budget = Math.sqrt(tier.maxPixels / css); // ratio that exactly fills the budget
  const ratio = Math.min(dpr || 1, tier.maxPixelRatio, budget) * scale;
  return Math.max(0.35, Math.round(ratio * 100) / 100);
}

/**
 * Decide the next render scale from the measured fps.
 * @returns {{scale:number, downgrade:boolean}}
 */
export function nextScale({ fps, target, scale, minScale, goodStreak = 0 }) {
  if (fps < target * 0.8) {
    if (scale > minScale + 1e-6) return { scale: Math.max(minScale, +(scale - 0.1).toFixed(2)), downgrade: false };
    return { scale, downgrade: fps < target * 0.7 };
  }
  if (fps >= target * 0.95 && goodStreak >= 3 && scale < 1) {
    return { scale: Math.min(1, +(scale + 0.05).toFixed(2)), downgrade: false };
  }
  return { scale, downgrade: false };
}

/* --------------------------------------------------------------- runtime */

function readGpuName() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { gpu: 'software', webgl: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { gpu: String(gpu || ''), webgl: true };
  } catch {
    return { gpu: '', webgl: true };
  }
}

function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}
function writeStore(v) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* private mode etc. */ }
}

export class PerformanceManager {
  /** @param {{quality?:string}} opts quality from config: auto | low | medium | high */
  constructor({ quality = 'auto' } = {}) {
    const params = new URLSearchParams(location.search);
    const forced = params.get('quality') || (quality !== 'auto' ? quality : null);
    const { gpu } = readGpuName();
    this.gpu = gpu;
    this.forced = TIERS[forced] ? forced : null;
    this.showFps = params.has('fps');

    const saved = readStore();
    const detected = detectTier({
      gpu,
      cores: navigator.hardwareConcurrency || 4,
      memory: navigator.deviceMemory || 4,
      screenPixels: (screen.width * screen.height) * (window.devicePixelRatio || 1) ** 2,
      touchOnly: matchMedia?.('(pointer: coarse)').matches && !matchMedia?.('(pointer: fine)').matches,
    });
    // A learned result for this same GPU wins over the guess (it can only be lower or equal).
    const learned = saved && saved.gpu === gpu && TIERS[saved.tier] ? saved : null;
    this.tierName = this.forced || (learned ? learned.tier : detected);
    this.initialTier = this.tierName;
    this.scale = this.forced ? 1 : (learned?.scale ?? 1);
    this.detected = detected;

    this.renderer = null;
    this.onScaleChange = null; // set by the engine → re-apply size
    this._scenes = new Set();
    this._frames = [];
    this._windowStart = 0;
    this._goodStreak = 0;
    this._slowStreak = 0;
    this._warmupUntil = 0;
    this._lastRender = 0;
    this._badge = null;
    window.DW_QUALITY = this.publicInfo();
  }

  get tier() { return TIERS[this.tierName]; }

  publicInfo() { return { tier: this.tierName, particles: this.tier.particles, scale: this.scale }; }

  /** Renderer constructor options that cannot change later. */
  rendererOptions() {
    return { antialias: this.tier.antialias, alpha: false, powerPreference: 'high-performance', stencil: false };
  }

  attach(renderer) {
    this.renderer = renderer;
    this.applyRenderer();
    if (this.showFps) this._makeBadge();
    this.warmup();
  }

  /** Ignore frame times for a moment (loading a world / story causes hitches). */
  warmup(ms = 2500) {
    this._warmupUntil = performance.now() + ms;
    this._frames.length = 0;
    this._windowStart = 0;
  }

  pixelRatio(cssWidth, cssHeight) {
    return computePixelRatio({ dpr: window.devicePixelRatio || 1, cssWidth, cssHeight, tier: this.tier, scale: this.scale });
  }

  /** Frame limiter: low tier draws at most ~30 fps (steadier than a jumpy 35–45). */
  shouldRender(now) {
    const interval = 1000 / this.tier.targetFps;
    if (this.tier.targetFps >= 60) { this._lastRender = now; return true; }
    if (now - this._lastRender < interval * 0.9) return false;
    this._lastRender = now;
    return true;
  }

  applyRenderer() {
    const r = this.renderer;
    if (!r) return;
    const t = this.tier;
    r.shadowMap.enabled = t.shadows;
    r.shadowMap.type = t.shadowType === 'pcfsoft' ? 2 /* PCFSoftShadowMap */ : t.shadowType === 'pcf' ? 1 /* PCFShadowMap */ : 0 /* BasicShadowMap */;
    r.shadowMap.needsUpdate = true;
  }

  /**
   * Tune a freshly loaded world / story stage for the current tier. Safe to call again.
   * @param {import('three').Object3D} root
   */
  applyScene(root) {
    if (!root) return;
    this._scenes.add(root);
    this.applyRenderer();
    const t = this.tier;
    root.traverse((o) => {
      if (o.isLight && o.shadow) {
        if (o.userData.dwCastShadow === undefined) o.userData.dwCastShadow = o.castShadow;
        o.castShadow = t.shadows && o.userData.dwCastShadow;
        if (o.castShadow && (o.shadow.mapSize.x > t.shadowMapSize || o.shadow.mapSize.y > t.shadowMapSize)) {
          o.shadow.mapSize.set(t.shadowMapSize, t.shadowMapSize);
          o.shadow.map?.dispose?.();
          o.shadow.map = null;
        }
      }
      if (o.isPoints && o.geometry?.attributes?.position) {
        const full = o.userData.dwFullCount ?? (o.userData.dwFullCount = o.geometry.attributes.position.count);
        if (full > 60) o.geometry.setDrawRange(0, Math.max(1, Math.floor(full * t.particles)));
      }
      if (o.isInstancedMesh) {
        const full = o.userData.dwFullCount ?? (o.userData.dwFullCount = o.count);
        if (full > 200) o.count = Math.max(1, Math.floor(full * t.bigInstances));
      }
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.needsUpdate = true; // shadow type / on-off → recompile once
      }
    });
  }

  forgetScene(root) { this._scenes.delete(root); }

  /** Call once per animation frame with the rAF timestamp. */
  sample(now) {
    if (document.hidden) { this._frames.length = 0; this._windowStart = 0; return; }
    if (now < this._warmupUntil) return;
    if (!this._windowStart) { this._windowStart = now; this._frames.length = 0; this._prev = now; return; }
    this._frames.push(now - this._prev);
    this._prev = now;
    if (now - this._windowStart < 2000) return;

    // Median frame time of the window → fps (ignores single GC hitches).
    const sorted = [...this._frames].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] || 16.7;
    const fps = 1000 / median;
    this._windowStart = now;
    this._frames.length = 0;
    this._updateBadge(fps);
    if (this.forced) return;

    const t = this.tier;
    this._goodStreak = fps >= t.targetFps * 0.95 ? this._goodStreak + 1 : 0;
    const { scale, downgrade } = nextScale({ fps, target: t.targetFps, scale: this.scale, minScale: t.minScale, goodStreak: this._goodStreak });
    if (scale !== this.scale) {
      if (scale > this.scale) this._goodStreak = 0; // wait for 3 more good windows before the next step up
      this.scale = scale;
      this.onScaleChange?.();
      this._save();
    }
    this._slowStreak = downgrade ? this._slowStreak + 1 : 0;
    if (this._slowStreak >= 2) this._downgrade();
    window.DW_QUALITY = this.publicInfo();
  }

  _downgrade() {
    const i = ORDER.indexOf(this.tierName);
    if (i <= 0) return;
    this.tierName = ORDER[i - 1];
    this.scale = 1;
    this._slowStreak = 0;
    this._goodStreak = 0;
    for (const root of this._scenes) this.applyScene(root);
    this.onScaleChange?.();
    this._save();
    this.warmup(1500);
    console.info(`[Doodle World] quality lowered to "${this.tierName}" for smooth motion`);
  }

  _save() {
    writeStore({ gpu: this.gpu, tier: this.tierName, scale: this.scale, at: Date.now() });
  }

  _makeBadge() {
    const b = document.createElement('div');
    b.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.6);color:#fff;font:12px/1.3 monospace;pointer-events:none;direction:ltr';
    document.body.appendChild(b);
    this._badge = b;
  }

  _updateBadge(fps) {
    if (!this._badge) return;
    const c = this.renderer?.domElement;
    const px = c ? { x: c.width, y: c.height } : null;
    this._badge.textContent = `${Math.round(fps)} fps · ${this.tierName}${this.forced ? ' (forced)' : ''} · scale ${this.scale}` +
      (px ? ` · ${px.x}×${px.y}` : '') + `\n${this.gpu.slice(0, 60)}`;
    this._badge.style.whiteSpace = 'pre';
  }

  dispose() {
    this._badge?.remove();
    this._scenes.clear();
  }
}
