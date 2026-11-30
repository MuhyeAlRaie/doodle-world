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
   * Start the camera. Maps every failure to a bilingual ErrorCode.
   */
  async start({ deviceId = null, width = 1280, height = 720 } = {}) {
    this.stop({ keepDevices: true });
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new DoodleError(ErrorCode.CAMERA_UNAVAILABLE, { details: 'getUserMedia unsupported — HTTPS context required' });
    }
    const constraints = {
      audio: false,
      video: deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: width }, height: { ideal: height } }
        : { facingMode: 'environment', width: { ideal: width }, height: { ideal: height } },
    };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      logDiagnostic('error', 'camera', 'getUserMedia failed', { name: err?.name, message: String(err?.message) });
      // Retry once without facingMode (desktops often have no environment camera).
      if (!deviceId) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: width }, height: { ideal: height } } });
        } catch (err2) {
          throw this._mapCameraError(err2);
        }
      } else {
        throw this._mapCameraError(err);
      }
    }

    this.stream = stream;
    this.track = stream.getVideoTracks()[0] || null;
    const settings = this.track?.getSettings?.() || {};
    this.currentDeviceId = settings.deviceId || deviceId || null;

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

  async switchToDevice(deviceId) {
    await this.start({ deviceId });
  }

  stop({ keepDevices = false } = {}) {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
      this.track = null;
    }
    if (this.video) this.video.srcObject = null;
    this.active = false;
    if (!keepDevices) this.devices = [];
    emit('camera:stopped', {});
  }
}
