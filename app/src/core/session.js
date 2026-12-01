/**
 * Doodle World — session orchestrator (spec §5, §6, §8).
 *
 * Runs the complete continuous loop on the Host computer:
 *   camera start → detection loop → automatic capture → image pipeline →
 *   character creation → world placement → render confirmation → FIFO (≤30) →
 *   pipeline reset → ready for the next drawing.
 *
 * The ONLY recurring operator action is entering the next child's name.
 * Nothing here ever uploads data; names live in session memory only and are
 * wiped at session end (spec §20).
 */

import { getConfig } from './config.js';
import { audio } from './audio.js';
import { emit } from './events.js';
import { DoodleError, ErrorCode, handleError, logDiagnostic } from './errors.js';
import { CameraManager } from '../camera/cameraManager.js';
import { detectPaper } from '../camera/paperDetector.js';
import { createMachine, step, CaptureState, referenceGrid, gridDiff } from '../camera/captureController.js';
import { processCapture } from '../imaging/pipeline.js';
import { WorldEngine, registerBuilder } from '../world/worldEngine.js';
import { CharacterManager } from '../world/characterManager.js';
import { loadWorldManifest } from '../world/worldLoader.js';
import { optimizeToWebp } from '../imaging/optimizer.js';
import { removeBackground } from '../imaging/backgroundRemoval.js';
import { PaperTracker } from '../camera/paperTracker.js';
import { refineQuad, scaleQuad } from '../camera/cornerRefiner.js';
import { ManualEditor } from '../imaging/manualEditor.js';
import '../worlds/index.js'; // register procedural builders

const LOW_RES_WIDTH = 240; // detection works on a small frame; capture stays full-res

export class SessionManager {
  constructor() {
    this.engine = null;
    this.characters = null;
    this.camera = new CameraManager();
    this.machine = createMachine();
    this.active = false;
    this.worldId = null;
    this.currentName = null;
    this.lastGray = null;
    this._detectTimer = null;
    this._lastFrameImageData = null; // for manual editor fallback
    this._processing = false;
    this._unsubs = [];
    this.editor = new ManualEditor();
    this._loopCanvas = document.createElement('canvas');
    this.tracker = new PaperTracker(); // steady quad + flicker tolerance between detectPaper() and the state machine
  }

  /** Must be called once after configs are loaded. */
  init() {
    this._applyMachineParams();
  }

  _applyMachineParams() {
    const cfg = getConfig();
    const d = cfg.camera.detection;
    const dp = cfg.camera.duplicatePrevention;
    this.machine.params = {
      stabilityFrames: d.stabilityFrames,
      stabilityDiffThreshold: d.stabilityDiffThreshold,
      captureDelayMs: d.captureDelayMs,
      cooldownMs: d.cooldownMs,
      removalDiffThreshold: dp.removalDiffThreshold,
      maxLockMs: dp.maxLockMs,
    };
  }

  /** Step 1+2: load world and start everything (spec §5 workflow). */
  async start(worldId, container) {
    const cfg = getConfig();
    this.worldId = worldId;
    emit('session:status', { key: 'loading' });

    this.engine = new WorldEngine(container, { quality: cfg.experience.visualEffects?.quality || 'auto' });
    await this.engine.init();
    const manifest = await loadWorldManifest(worldId, cfg.worlds);
    await this.engine.loadWorld(manifest);

    this.characters = new CharacterManager(this.engine, cfg.capacity);
    this.characters.attach(this.engine.scene);

    this.engine.start();
    this._unsubs.push(this.engine.onFrame(() => {}));

    // Audio ambient (config-driven; silent if audio disabled).
    audio.setVolume(cfg.experience.audio?.masterVolume ?? 0.7);
    audio.ambientEnabled = cfg.experience.audio?.ambientEnabled ?? true;
    audio.sfxEnabled = cfg.experience.audio?.sfxEnabled ?? true;
    audio.playAmbient(worldId, manifest.audio || {});

    // Pre-load the neural background-removal model in the background (offline,
    // vendored). Never blocks the session; falls back to flood-fill if absent.
    import('../imaging/mlRemoval.js')
      .then((m) => m.warmUp(cfg.experience.imaging?.backgroundRemoval || {}))
      .catch(() => {});

    this.tracker.reset();
    this.active = true;
    emit('session:started', { worldId, worldName: manifest.name });
    emit('session:status', { key: 'waiting' });
    return manifest;
  }

  /** Start the camera + automatic detection loop (called by UI after session start). */
  async startCamera(preferredDeviceId = null) {
    const cfg = getConfig();
    const res = cfg.camera.resolution;
    await this.camera.start({
      deviceId: preferredDeviceId || cfg.camera.preferredCameraId,
      width: res.width,
      height: res.height,
      aspectRatio: cfg.camera.aspectRatio ?? (res.width / res.height),
      fallbacks: cfg.camera.resolutionFallbacks,
    });
    this._beginDetectionLoop();
    emit('camera:ready', {});
  }

  _beginDetectionLoop() {
    const cfg = getConfig();
    const interval = cfg.camera.detection.detectionIntervalMs || 90;
    clearInterval(this._detectTimer);
    this._detectTimer = setInterval(() => this._detectionTick(), interval);
    logDiagnostic('info', 'session', `Detection loop running every ${interval}ms`);
  }

  _detectionTick() {
    if (!this.active || !this.camera.active) return;
    if (this._processing) return;

    const now = performance.now();
    const cfg = getConfig();
    const d = cfg.camera.detection;

    // Low-res frame for detection.
    const video = this.camera.video;
    if (!video?.videoWidth) return;
    const scale = LOW_RES_WIDTH / video.videoWidth;
    const lw = LOW_RES_WIDTH;
    const lh = Math.round(video.videoHeight * scale);
    const c = this._loopCanvas;
    if (c.width !== lw || c.height !== lh) { c.width = lw; c.height = lh; }
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, lw, lh);
    const imageData = ctx.getImageData(0, 0, lw, lh);

    // Stability signal.
    const gray = new Float32Array(lw * lh);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = 0.299 * imageData.data[p] + 0.587 * imageData.data[p + 1] + 0.114 * imageData.data[p + 2];
    }
    const fdiff = this.lastGray ? (this._meanDiff(this.lastGray, gray)) : 255;
    this.lastGray = gray;

    // Duplicate-prevention signal: is the SAME paper still present?
    let removedDiff = null;
    if (this.machine.state === CaptureState.LOCKED && this.machine.referenceGrid) {
      removedDiff = gridDiff(this.machine.referenceGrid, referenceGrid(imageData, 32));
    }

    // Detection only matters in active states.
    let detection = null;
    if ([CaptureState.IDLE, CaptureState.PRESENT, CaptureState.COUNTDOWN].includes(this.machine.state)) {
      detection = detectPaper(imageData, {
        minPaperAreaRatio: d.minPaperAreaRatio,
        maxPaperAreaRatio: d.maxPaperAreaRatio,
        minBrightness: d.brightnessMin,
        maxBrightness: d.brightnessMax,
        minBlurVariance: d.blurVarianceMin,
      });
      // Temporal tracking: smooth the corners, ride out 1–3 lost frames, ignore one-frame jumps.
      const tracked = this.tracker.update(detection, now);
      if (tracked.present && tracked.corners) {
        const base = detection.present ? detection : (this.tracker.lastDetection || detection);
        detection = {
          ...base,
          present: true,
          corners: tracked.corners,
          rawCorners: base.corners,
          coasting: tracked.coasting,
          confidence: tracked.confidence,
          problems: detection.problems,
          brightness: detection.brightness,
          blurVariance: detection.blurVariance,
        };
      } else if (detection.present) {
        detection = { ...detection, present: false };
      }
      emit('camera:detection', { detection, lowResSize: [lw, lh] });
    }

    // Feed the pure state machine.
    const { machine, events } = step(this.machine, {
      type: 'frame',
      present: detection ? detection.present : this.machine.state !== CaptureState.IDLE,
      frameDiff: fdiff,
      now,
      removedDiff,
    });
    this.machine = machine;

    for (const ev of events) {
      if (ev.type === 'status') emit('capture:status', { key: ev.key });
      if (ev.type === 'capture') this._doCapture(!!ev.manual, { lw, lh, detection });
      if (ev.type === 'success') { audio.playSfx('success'); }
      if (ev.type === 'failure') { audio.playSfx('error'); }
      if (ev.type === 'released') { this.tracker.reset(); emit('capture:released', {}); }
    }
  }

  _meanDiff(a, b) {
    const n = Math.min(a.length, b.length);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
    return n ? sum / n : 255;
  }

  /** Automatic (or manual) capture → pipeline → character (spec §8.1). */
  async _doCapture(manual, { lh, detection }) {
    if (this._processing) return;
    this._processing = true;
    emit('capture:status', { key: 'capturing' });
    audio.playSfx('shutter');
    try {
      // Phone-style capture: a full-resolution still when the camera supports it.
      const camCfg = getConfig().camera;
      const shot = await this.camera.grabPhoto({ stillCapture: camCfg.stillCapture ?? 'auto', maxSide: camCfg.maxCaptureSide ?? 4032 });
      const fullFrame = shot?.imageData;
      if (!fullFrame) throw new DoodleError(ErrorCode.CAMERA_DISCONNECTED, { details: 'no frame available' });
      logDiagnostic('info', 'session', 'frame captured', { source: shot.source, w: fullFrame.width, h: fullFrame.height });

      // Re-run detection at low-res scale for corners if missing (manual captures).
      let det = detection;
      if (!det?.corners) {
        const c = this._loopCanvas;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const img = ctx.getImageData(0, 0, c.width, c.height);
        const cfg = getConfig();
        det = detectPaper(img, {
          minPaperAreaRatio: cfg.camera.detection.minPaperAreaRatio,
          maxPaperAreaRatio: cfg.camera.detection.maxPaperAreaRatio,
        });
      }
      // Detection ran on the low-res loop canvas; map its corners onto THIS capture (any size).
      const scale = fullFrame.width / this._loopCanvas.width;
      det = { ...det, _detectScale: scale };
      // Sub-pixel corner refinement on the full-resolution capture (edge line fitting).
      if (det.corners) {
        const refined = refineQuad(fullFrame, scaleQuad(det.corners, scale));
        if (refined.ok) {
          // Pull the quad in a hair so the warped page excludes the paper's own edge fringe.
          const q = refined.corners;
          const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4, cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
          const diag = Math.hypot(q.br.x - q.tl.x, q.br.y - q.tl.y);
          const k = 1 - (0.004 * diag) / Math.max(1, diag / 2);
          const inset = Object.fromEntries(Object.entries(q).map(([key, p]) => [key, { x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k }]));
          det = { ...det, corners: scaleQuad(inset, 1 / scale), refined: true };
        }
        logDiagnostic('info', 'session', 'paper corners', {
          refined: refined.ok, reason: refined.reason, shiftPx: refined.maxShift ? Math.round(refined.maxShift) : undefined,
        });
      }
      this._lastFrameImageData = fullFrame;

      // Duplicate prevention lock begins at grab (spec §6.4).
      const ref = referenceGrid(this._loopCanvas.getContext('2d').getImageData(0, 0, this._loopCanvas.width, this._loopCanvas.height), 32);
      const { machine } = step(this.machine, { type: 'captureDone', refGrid: ref, now: performance.now() });
      this.machine = machine;

      // Pipeline (all local): warp → rotate → BG removal → WebP/PNG.
      emit('capture:status', { key: 'removingBg' });
      const result = await processCapture(fullFrame, det, { ml: getConfig().experience.imaging?.backgroundRemoval || {} });

      if (result.pngFallback) {
        handleError(new DoodleError(ErrorCode.WEBP_FAILED_PNG_FALLBACK, { recoverable: true }), { area: 'pipeline' });
      }

      // Review mode: let the operator tidy the cut-out with the Magic Wand before adding.
      const exp = getConfig().experience;
      if (exp.reviewBeforeAdd ?? exp.session?.reviewBeforeAdd) {
        this.editor.load(result.pixels);
        this._reviewPending = true;
        emit('capture:status', { key: 'reviewing' });
        emit('editor:offer', { review: true });
        return; // machine stays in PROCESSING until addFromEditedImage() / cancelReview()
      }

      // Character creation + world placement (§8.1) — success only after render.
      emit('capture:status', { key: 'creating' });
      const cfg = getConfig();
      const { id } = await this.characters.add(result.blob, {
        name: this.currentName,
        showLabel: cfg.experience.session?.showNameLabels,
        spawnBurst: cfg.experience.visualEffects?.spawnBurst,
      });
      emit('capture:status', { key: 'adding', id });
      logDiagnostic('info', 'session', `Character ${id} added (${result.mime}, ${Math.round(result.bytes / 1024)} KB)`);

      // Render confirmation comes via engine frames → machine 'processOk'.
      this._awaitRenderConfirmation(id);
      this.currentName = null; // name consumed (session-only)
      emit('capture:consumedName', {});
    } catch (err) {
      const payload = handleError(err, { area: 'session' });
      const { machine } = step(this.machine, { type: 'processFail', error: payload.code, now: performance.now() });
      this.machine = machine;
      if (err?.offerEditor) {
        // The pipeline's perspective-corrected paper is a far better editor source
        // than the raw camera frame (RGB is intact, only alpha was edited).
        if (err.result?.pixels) this.editor.load(err.result.pixels);
        emit('editor:offer', { frame: this._lastFrameImageData, detection: null, preloaded: !!err.result?.pixels });
      }
    } finally {
      this._processing = false;
      this._lastFrameImageData = null; // a 12 MP frame is ~48 MB — release it (editor uses the pipeline's paper)
    }
  }

  _awaitRenderConfirmation(id) {
    const un = this.engine.onFrame(() => {
      // By the next rendered frame the sprite exists → confirm success.
      un();
      const { machine } = step(this.machine, { type: 'processOk', now: performance.now() });
      this.machine = machine;
      emit('capture:confirmed', { id });
    });
  }

  /** Manual capture fallback (spec §6.3). */
  manualCapture() {
    const { machine, events } = step(this.machine, { type: 'forceCapture', now: performance.now() });
    this.machine = machine;
    for (const ev of events) {
      if (ev.type === 'capture') this._doCapture(true, { lh: 0, detection: null });
    }
  }

  /** Operator entered the child's name (session memory only). */
  setChildName(name) {
    this.currentName = name?.trim()?.slice(0, getConfig().experience.session?.nameMaxLength || 24) || null;
    emit('session:name', { hasName: !!this.currentName });
  }

  /** Manual editor path: apply edited image without re-capture (spec §7.3). */
  async addFromEditedImage() {
    if (!this.editor.current) throw new DoodleError(ErrorCode.UNKNOWN, { details: 'editor empty' });
    this._processing = true;
    this._reviewPending = false;
    try {
      const trimmed = this.editor.exportTrimmed();
      const optimized = await optimizeToWebp(trimmed);
      const cfg = getConfig();
      const { id } = await this.characters.add(optimized.blob, {
        name: this.currentName,
        showLabel: cfg.experience.session?.showNameLabels,
        spawnBurst: cfg.experience.visualEffects?.spawnBurst,
      });
      this.currentName = null;
      const { machine } = step(this.machine, { type: 'processOk', now: performance.now() });
      this.machine = machine;
      audio.playSfx('success');
      emit('capture:confirmed', { id, viaEditor: true });
      return id;
    } catch (err) {
      const payload = handleError(err, { area: 'editor' });
      const { machine } = step(this.machine, { type: 'processFail', error: payload.code, now: performance.now() });
      this.machine = machine;
      throw err;
    } finally {
      this._processing = false;
    }
  }

  /** Operator closed the review editor without adding → back to waiting. */
  cancelReview() {
    if (!this._reviewPending) return;
    this._reviewPending = false;
    this.machine = step(this.machine, { type: 'reset' }).machine;
    emit('capture:status', { key: 'waiting' });
  }

  /** Give the UI the editor source (paper crop of the last frame). */
  prepareEditorSource(preloaded = false) {
    if (preloaded && this.editor.current) return true;
    if (!this._lastFrameImageData) return false;
    // Reuse pipeline result if present; otherwise crop center region.
    const img = this._lastFrameImageData;
    this.editor.load({ data: new Uint8ClampedArray(img.data), width: img.width, height: img.height });
    return true;
  }

  /** End session: full cleanup (spec §20). */
  async endSession() {
    this.active = false;
    clearInterval(this._detectTimer);
    this._detectTimer = null;
    this.camera.stop();                     // webcam released
    this.characters?.clearAll();            // characters + textures disposed
    this.characters?.dispose();
    this.engine?.stop();
    this.engine?.dispose();
    audio.stopAmbient();
    this.currentName = null;                // names wiped
    this.lastGray = null;
    this._lastFrameImageData = null;
    this.machine = step(this.machine, { type: 'reset' }).machine;
    for (const un of this._unsubs.splice(0)) un?.();
    emit('session:ended', {});
    logDiagnostic('info', 'session', 'Session ended — all temporary data cleared');
  }
}

export const session = new SessionManager();
