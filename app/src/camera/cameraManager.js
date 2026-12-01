/**
 * Doodle World — camera manager (Host webcam, spec §6.1, §6.5).
 * getUserMedia access, device selection, live preview, failure recovery.
 * The camera stays active across drawings — it is never restarted between
 * children; only session end stops the tracks (spec §20).
 */

import { DoodleError, ErrorCode, logDiagnostic } from '../core/errors.js';
import { emit } from '../core/events.js';

export class CameraManager {
  constructor() {
    this.stream = null;
    this.video = null;
    this.track = null;
    this.devices = [];
    this.currentDeviceId = null;
    this.grabCanvas = null;
    this.photoCanvas = null;
    this.imageCapture = null;
    this.active = false;
    this._deviceChangeHandler = null;
  }

  /** Attach a <video> element that will show the live preview. */
  attachVideo(videoEl) {
    this.video = videoEl;
  }

  async listDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    this.devices = devices.filter((d) => d.kind === 'videoinput');
    return this.devices;
  }

  /**
   * Start the camera at PHONE-PHOTO size (default 4032×3024, 4:3, 12 MP) instead
   * of webcam size. Browsers treat these as "ideal" values, so a device that
   * cannot reach them simply returns its best mode; a ladder of smaller rungs
   * covers drivers that reject or choke on very large requests.
   * Maps every failure to a bilingual ErrorCode.
   */
  async start({
    deviceId = null,
    width = 4032,
    height = 3024,
    aspectRatio = 4 / 3,
    fallbacks = [[2592, 1944], [1920, 1440], [1280, 960], [1280, 720]],
  } = {}) {
    this.stop({ keepDevices: true });
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new DoodleError(ErrorCode.CAMERA_UNAVAILABLE, { details: 'getUserMedia unsupported — HTTPS context required' });
    }
    const rungs = [[width, height], ...fallbacks.filter(([w]) => w < width)];
    let stream = null;
    let lastErr = null;
    for (const [w, h] of rungs) {
      const base = { width: { ideal: w }, height: { ideal: h }, ...(aspectRatio ? { aspectRatio: { ideal: aspectRatio } } : {}) };
      // Desktops often have no "environment" camera → retry the same size without facingMode.
      const attempts = deviceId ? [{ deviceId: { exact: deviceId }, ...base }] : [{ facingMode: 'environment', ...base }, base];
      for (const video of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
          break;
        } catch (err) {
          lastErr = err;
          logDiagnostic('warn', 'camera', 'getUserMedia attempt failed', { w, h, name: err?.name, message: String(err?.message) });
          if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') throw this._mapCameraError(err);
        }
      }
      if (stream) break;
    }
    if (!stream) throw this._mapCameraError(lastErr);

    this.stream = stream;
    this.track = stream.getVideoTracks()[0] || null;
    const settings = this.track?.getSettings?.() || {};
    this.currentDeviceId = settings.deviceId || deviceId || null;
    this.imageCapture = null;
    try {
      if (this.track && typeof ImageCapture !== 'undefined') this.imageCapture = new ImageCapture(this.track);
    } catch { this.imageCapture = null; }
    logDiagnostic('info', 'camera', 'stream started', {
      w: settings.width, h: settings.height, fps: settings.frameRate, still: !!this.imageCapture,
    });

    if (this.track) {
      this.track.addEventListener('ended', () => {
        this.active = false;
        emit('camera:disconnected', { deviceId: this.currentDeviceId });
      });
    }
    if (this.video) {
      this.video.srcObject = stream;
      await this.video.play().catch(() => { /* autoplay-safe: muted stream */ });
    }
    this.active = true;
    await this.listDevices();
    emit('camera:started', { deviceId: this.currentDeviceId });
    return { deviceId: this.currentDeviceId, settings };
  }

  _mapCameraError(err) {
    switch (err?.name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return new DoodleError(ErrorCode.CAMERA_PERMISSION_DENIED, { details: err?.message });
      case 'NotFoundError':
      case 'OverconstrainedError':
        return new DoodleError(ErrorCode.CAMERA_UNAVAILABLE, { details: err?.message });
      case 'NotReadableError':
      case 'AbortError':
        return new DoodleError(ErrorCode.CAMERA_IN_USE, { details: err?.message });
      default:
        return new DoodleError(ErrorCode.CAMERA_UNAVAILABLE, { details: err?.message || String(err) });
    }
  }

  /** Grab a full-resolution RGBA frame as an ImageData. */
  grabFrame(targetWidth = null) {
    if (!this.video || !this.active || !this.video.videoWidth) return null;
    const w = targetWidth || this.video.videoWidth;
    const scale = w / this.video.videoWidth;
    const h = Math.round(this.video.videoHeight * scale);
    if (!this.grabCanvas) this.grabCanvas = document.createElement('canvas');
    const canvas = this.grabCanvas;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(this.video, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  }

  /**
   * Capture a full-resolution STILL like a phone photo. Uses ImageCapture.takePhoto()
   * (sensor resolution, Chrome/Android and most desktop Chromium) when available and
   * consistent with the preview; otherwise falls back to the current video frame.
   * @param {{stillCapture?:'auto'|'frame', maxSide?:number}} opts
   * @returns {Promise<{imageData:ImageData, source:'photo'|'frame'}|null>}
   */
  async grabPhoto({ stillCapture = 'auto', maxSide = 4032 } = {}) {
    if (!this.video || !this.active || !this.video.videoWidth) return null;
    if (stillCapture !== 'frame' && this.imageCapture) {
      try {
        let opts;
        try {
          const caps = await this.imageCapture.getPhotoCapabilities();
          const mw = caps?.imageWidth?.max, mh = caps?.imageHeight?.max;
          if (mw && mh) opts = { imageWidth: Math.min(mw, maxSide), imageHeight: Math.min(mh, Math.round(maxSide * (mh / mw))) };
        } catch { /* capabilities unavailable → default photo size */ }
        const blob = await this.imageCapture.takePhoto(opts);
        const bitmap = await createImageBitmap(blob); // honours EXIF orientation
        try {
          const vAspect = this.video.videoWidth / this.video.videoHeight;
          const pAspect = bitmap.width / bitmap.height;
          // A still with a different aspect/orientation than the preview has a
          // different field of view → detected corners would not map. Use the frame.
          if (Math.abs(pAspect / vAspect - 1) <= 0.03) {
            const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
            const w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k);
            if (!this.photoCanvas) this.photoCanvas = document.createElement('canvas');
            const c = this.photoCanvas;
            c.width = w; c.height = h;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(bitmap, 0, 0, w, h);
            const imageData = ctx.getImageData(0, 0, w, h);
            c.width = c.height = 1; // release the big backing store
            return { imageData, source: 'photo' };
          }
          logDiagnostic('info', 'camera', 'still aspect differs from preview — using video frame', { vAspect, pAspect });
        } finally {
          bitmap.close?.();
        }
      } catch (err) {
        logDiagnostic('warn', 'camera', 'takePhoto failed — using video frame', { error: String(err?.message || err) });
      }
    }
    const imageData = this.grabFrame();
    return imageData ? { imageData, source: 'frame' } : null;
  }

  async switchToDevice(deviceId) {
    await this.start({ deviceId });
  }

  stop({ keepDevices = false } = {}) {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
      this.track = null;
    }
    this.imageCapture = null;
    if (this.video) this.video.srcObject = null;
    this.active = false;
    if (!keepDevices) this.devices = [];
    emit('camera:stopped', {});
  }
}
