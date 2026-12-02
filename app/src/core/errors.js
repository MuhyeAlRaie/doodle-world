/**
 * Doodle World — unified error handling (spec §22).
 * Every failure maps to a stable code that resolves to a bilingual message.
 * Existing characters are NEVER lost because of a processing error:
 * handlers upstream guarantee FIFO replacement only happens after success.
 *
 * Diagnostics: a bounded in-memory log with no personal data (no names,
 * no images). Exportable from Settings for support purposes.
 */

import { emit } from './events.js';

export const ErrorCode = {
  PAPER_NOT_DETECTED: 'PAPER_NOT_DETECTED',
  POOR_LIGHTING: 'POOR_LIGHTING',
  BLURRY_IMAGE: 'BLURRY_IMAGE',
  CROP_FAILED: 'CROP_FAILED',
  BG_REMOVAL_FAILED: 'BG_REMOVAL_FAILED',
  BG_REMOVAL_LOW_QUALITY: 'BG_REMOVAL_LOW_QUALITY',
  WEBP_FAILED_PNG_FALLBACK: 'WEBP_FAILED_PNG_FALLBACK',
  IMAGE_TIMEOUT: 'IMAGE_TIMEOUT',
  CHARACTER_CREATE_FAILED: 'CHARACTER_CREATE_FAILED',
  RENDER_FAILED: 'RENDER_FAILED',
  WORLD_ASSET_MISSING: 'WORLD_ASSET_MISSING',
  WORLD_INVALID: 'WORLD_INVALID',
  CACHE_CORRUPTED: 'CACHE_CORRUPTED',
  STORAGE_LOW: 'STORAGE_LOW',
  OFFLINE_ASSET_MISSING: 'OFFLINE_ASSET_MISSING',
  REMOTE_NOT_CONFIGURED: 'REMOTE_NOT_CONFIGURED',
  REMOTE_UNAVAILABLE: 'REMOTE_UNAVAILABLE',
  UPLOAD_FAILED: 'UPLOAD_FAILED',
  UPLOAD_INVALID: 'UPLOAD_INVALID',
  UNKNOWN: 'UNKNOWN',
};

export class DoodleError extends Error {
  constructor(code, { details = null, recoverable = true } = {}) {
    super(code);
    this.name = 'DoodleError';
    this.code = ErrorCode[code] || ErrorCode.UNKNOWN;
    this.details = details;
    this.recoverable = recoverable;
  }
}

const diagnostics = {
  entries: [],
  max: 250,
};

export function logDiagnostic(level, area, message, data = null) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    area,
    message,
    data: data ? safeClone(data) : null,
  };
  diagnostics.entries.push(entry);
  if (diagnostics.entries.length > diagnostics.max) diagnostics.entries.shift();
  const logger = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  logger(`[${area}] ${message}`, data ?? '');
  return entry;
}

function safeClone(data) {
  try {
    const seen = new WeakSet();
    return JSON.parse(JSON.stringify(data, (k, v) => {
      if (typeof v === 'object' && v !== null) {
        if (seen.has(v)) return '[circular]';
        seen.add(v);
      }
      if (typeof HTMLCanvasElement !== 'undefined' && v instanceof HTMLCanvasElement) return '[dom]';
      if (typeof Blob !== 'undefined' && v instanceof Blob) return `[blob ${v.size}]`;
      if (typeof ImageData !== 'undefined' && v instanceof ImageData) return `[image ${v.width}x${v.height}]`;
      return v;
    }));
  } catch {
    return null;
  }
}

export function exportDiagnostics() {
  return diagnostics.entries.map((e) => `[${e.ts}] ${e.level.toUpperCase()} ${e.area}: ${e.message}${e.data ? ' ' + JSON.stringify(e.data) : ''}`).join('\n');
}

export function diagnosticsCount() {
  return diagnostics.entries.length;
}

/**
 * Handle an error: logs it, emits 'app:error' for the UI, and classifies it.
 * Never throws — a failing pipeline must degrade gracefully.
 */
export function handleError(err, { area = 'app', silent = false } = {}) {
  const isDoodle = err instanceof DoodleError;
  const code = isDoodle ? err.code : ErrorCode.UNKNOWN;
  logDiagnostic(isDoodle ? 'warn' : 'error', area, err.message || code, err.details);
  const payload = { code, details: err.details ?? (isDoodle ? null : String(err.message)), recoverable: isDoodle ? err.recoverable : true, area };
  if (!silent) emit('app:error', payload);
  return payload;
}
