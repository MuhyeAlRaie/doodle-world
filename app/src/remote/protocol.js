/**
 * Doodle World — phone ⇄ screen protocol (pure helpers, shared by both sides).
 *
 * Flow (one drawing):
 *   1. The screen (client PC) shows a QR code: upload.html?s=<screenId>&w=<worldId>&l=<lang>
 *   2. The child's phone removes the background ON THE PHONE, then inserts ONE row
 *      into Supabase table `doodle_uploads` (image as base64 WebP + type + name),
 *      and pings the realtime channel `<prefix><screenId>`.
 *   3. The screen fetches the row (Row Level Security only lets it read rows
 *      whose session_id equals the x-dw-screen header it sends), saves the image
 *      in the browser (IndexedDB), adds the character to the world, and DELETES
 *      the row from Supabase. A slow poll catches any missed ping.
 *
 * The screen id is a 128-bit random secret: knowing it is what lets a phone
 * send drawings to that screen, and what lets that screen read them.
 */

export const SCREEN_ID_RE = /^[A-Za-z0-9_-]{22,64}$/;
export const UPLOAD_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const WORLD_ID_RE = /^[a-z0-9-]{1,64}$/;
export const SCREEN_HEADER = 'x-dw-screen';
export const BROADCAST_EVENT = 'upload';

/** New random screen id (22 chars base64url = 132 bits). */
export function newScreenId(randomBytes = defaultRandom) {
  return toBase64Url(randomBytes(16)).slice(0, 22);
}

function defaultRandom(n) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return a;
}

export function isValidScreenId(id) {
  return typeof id === 'string' && SCREEN_ID_RE.test(id);
}

export function channelName(prefix, screenId) {
  return `${prefix || 'doodle-world:'}${screenId}`;
}

/** Build the URL encoded in the QR code. */
export function buildUploadUrl({ base, page = 'upload.html', screenId, worldId, lang, askName = true }) {
  const url = new URL(page, base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('s', screenId);
  if (worldId) url.searchParams.set('w', worldId);
  if (lang) url.searchParams.set('l', lang);
  if (!askName) url.searchParams.set('n', '0');
  return url.toString();
}

/** Parse + validate the phone page's query string (untrusted input). */
export function parseUploadParams(search) {
  const p = new URLSearchParams(search);
  const screenId = p.get('s') || '';
  const worldId = p.get('w') || '';
  const lang = p.get('l') || '';
  return {
    askName: p.get('n') !== '0',
    screenId: isValidScreenId(screenId) ? screenId : null,
    worldId: WORLD_ID_RE.test(worldId) ? worldId : null,
    lang: lang === 'ar' || lang === 'en' ? lang : null,
  };
}

/** Clean a child's first name (phone input): trims, collapses spaces, strips control chars. */
export function cleanName(raw, max = 24) {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').replace(/\s+/g, ' ').trim();
  return s ? Array.from(s).slice(0, max).join('') : null;
}

/* ---------------- base64 (binary-safe, no DOM) ---------------- */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  t['-'.charCodeAt(0)] = 62; t['_'.charCodeAt(0)] = 63; // accept base64url too
  return t;
})();

export function bytesToBase64(bytes) {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '==';
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  return out;
}

export function base64ToBytes(str) {
  const clean = String(str).replace(/[\s=]/g, '');
  const len = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(len);
  let buf = 0, bits = 0, o = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    const v = c < 128 ? B64_LOOKUP[c] : -1;
    if (v < 0) throw new Error('invalid base64');
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 255;
    }
  }
  return out.subarray(0, o);
}

export function toBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Sniff the image type from magic bytes (never trust the row's mime blindly). */
export function sniffImageMime(bytes) {
  if (bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
  return null;
}
