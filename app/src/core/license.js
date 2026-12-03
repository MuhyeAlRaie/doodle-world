/**
 * Doodle World — clients, plans & subscriptions (v1.2).
 *
 * ONE deployment serves every client. Each client is a folder
 *   app/clients/<client-id>/client.json
 * and opens the app with   https://<app-domain>/?client=<client-id>
 * (the id is remembered on that PC, so the bookmark / installed app keeps working).
 * No ?client and nothing remembered  →  the public demo (app/clients/demo/client.json).
 *
 * Plans
 *   demo           no login · N minutes per world session · max M drawings per world · nothing saved
 *   standard       login · subscription dates · the ready-made worlds · 30 characters (FIFO)
 *   private-world  login · subscription dates · exactly ONE world (their own) · 30 characters (FIFO)
 *
 * HONEST LIMITS — this is a static site: client.json is public and the check runs in the
 * browser. It stops normal use after expiry and keeps casual visitors out; it is not
 * bank-grade security. Always use passwordSha256 (never a plain password) and strong passwords.
 *
 * The pure functions (no DOM) are unit-tested in tests/license.test.mjs.
 */

export const PLANS = ['demo', 'standard', 'private-world'];
export const CLIENT_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;
export const DEMO_CLIENT_ID = 'demo';
export const LOCKED_CAPACITY = 30;
const DAY = 86400000;

export const DEMO_DEFAULTS = Object.freeze({
  sessionMinutes: 5,
  maxDrawingsPerWorld: 2,
  ctaUrl: 'https://doodleworld.vortigate.com/#contact',
});

/* ------------------------------------------------------------------ pure helpers */

/** Which client does this page belong to? URL ?client=… wins, then the remembered id, then the demo. */
export function resolveClientId(search = '', stored = null) {
  let fromUrl = null;
  try { fromUrl = new URLSearchParams(search).get('client'); } catch { /* ignore */ }
  if (fromUrl && CLIENT_ID_RE.test(fromUrl)) return { id: fromUrl, fromUrl: true };
  if (stored && CLIENT_ID_RE.test(stored)) return { id: stored, fromUrl: false };
  return { id: DEMO_CLIENT_ID, fromUrl: false };
}

/** "2027-11-30" → that day in local time. start = 00:00:00, end = 23:59:59.999. */
export function parseDay(value, endOfDay = false) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const [y, m, d] = value.split('-').map(Number);
  const date = endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d, 0, 0, 0, 0);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return NaN;
  return date.getTime();
}

/**
 * Validate + normalise a client.json. Throws Error with a readable message.
 * @returns normalised client object
 */
export function validateClient(raw, expectedId = null) {
  const problems = [];
  if (!raw || typeof raw !== 'object') throw new Error('client.json is not a JSON object');
  if (!CLIENT_ID_RE.test(String(raw.id || ''))) problems.push('id must be lowercase letters, digits and dashes (2–48 chars)');
  if (expectedId && raw.id !== expectedId) problems.push(`id "${raw.id}" does not match the folder name "${expectedId}"`);
  if (!PLANS.includes(raw.plan)) problems.push(`plan must be one of: ${PLANS.join(', ')}`);
  if (raw.active === false) { /* allowed: a suspended client */ }

  const worlds = raw.worlds == null ? null : raw.worlds;
  if (worlds !== null && (!Array.isArray(worlds) || !worlds.every((w) => typeof w === 'string' && w))) {
    problems.push('worlds must be a list of world ids, e.g. ["magical-garden"]');
  }
  if (raw.plan === 'private-world' && (!Array.isArray(worlds) || worlds.length !== 1)) {
    problems.push('plan "private-world" needs exactly ONE world in "worlds", e.g. ["bloom-garden"]');
  }

  let startMs = NaN; let endMs = NaN;
  if (raw.plan !== 'demo') {
    const sub = raw.subscription || {};
    startMs = parseDay(sub.start, false);
    endMs = parseDay(sub.end, true);
    if (Number.isNaN(startMs)) problems.push('subscription.start must be a date like "2026-12-01"');
    if (Number.isNaN(endMs)) problems.push('subscription.end must be a date like "2027-11-30"');
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs <= startMs) problems.push('subscription.end must be after subscription.start');

    const auth = raw.auth || {};
    if (!auth.username || typeof auth.username !== 'string') problems.push('auth.username is required');
    const hasHash = typeof auth.passwordSha256 === 'string' && /^[0-9a-f]{64}$/i.test(auth.passwordSha256);
    const hasPlain = typeof auth.password === 'string' && auth.password.length > 0;
    if (!hasHash && !hasPlain) problems.push('auth.passwordSha256 (recommended) or auth.password is required');
    if (hasHash && hasPlain) problems.push('use only ONE of auth.passwordSha256 / auth.password');
  }

  if (problems.length) throw new Error(`clients/${expectedId || raw.id}/client.json: ${problems.join(' · ')}`);

  const demo = raw.plan === 'demo'
    ? {
        sessionMinutes: clampNum(raw.demo?.sessionMinutes, 1, 120, DEMO_DEFAULTS.sessionMinutes),
        maxDrawingsPerWorld: clampNum(raw.demo?.maxDrawingsPerWorld, 1, 30, DEMO_DEFAULTS.maxDrawingsPerWorld),
        ctaUrl: typeof raw.demo?.ctaUrl === 'string' ? raw.demo.ctaUrl : DEMO_DEFAULTS.ctaUrl,
      }
    : null;

  return {
    id: raw.id,
    plan: raw.plan,
    active: raw.active !== false,
    displayName: raw.displayName || null,
    worlds: worlds ? [...worlds] : null,
    defaultWorld: typeof raw.defaultWorld === 'string' ? raw.defaultWorld : null,
    subscription: raw.plan === 'demo' ? null : { start: raw.subscription.start, end: raw.subscription.end, startMs, endMs },
    auth: raw.plan === 'demo' ? null : {
      username: String(raw.auth.username),
      passwordSha256: raw.auth.passwordSha256 ? raw.auth.passwordSha256.toLowerCase() : null,
      password: raw.auth.passwordSha256 ? null : raw.auth.password,
    },
    maxCharacters: LOCKED_CAPACITY,
    demo,
    contactUrl: typeof raw.contactUrl === 'string' ? raw.contactUrl : DEMO_DEFAULTS.ctaUrl,
    branding: raw.branding && typeof raw.branding === 'object' ? raw.branding : null,
    experience: raw.experience && typeof raw.experience === 'object' ? raw.experience : null,
  };
}

function clampNum(v, min, max, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
}

/**
 * Is the client allowed to run at time `now`?
 * @returns {{ok:boolean, status:'ok'|'demo'|'suspended'|'not-started'|'expired', daysLeft:number|null}}
 */
export function evaluateLicense(client, now) {
  if (!client.active) return { ok: false, status: 'suspended', daysLeft: null };
  if (client.plan === 'demo') return { ok: true, status: 'demo', daysLeft: null };
  const { startMs, endMs } = client.subscription;
  if (now < startMs) return { ok: false, status: 'not-started', daysLeft: null };
  if (now > endMs) return { ok: false, status: 'expired', daysLeft: 0 };
  return { ok: true, status: 'ok', daysLeft: Math.max(0, Math.ceil((endMs - now) / DAY)) };
}

/** The clock we trust: the newest of server time, this PC's clock and the newest time ever seen. */
export function trustedNow({ serverMs = NaN, localMs = Date.now(), lastSeenMs = 0 } = {}) {
  const candidates = [localMs, lastSeenMs].filter(Number.isFinite);
  if (Number.isFinite(serverMs)) candidates.push(serverMs);
  return Math.max(...candidates);
}

/** Demo rule: may another drawing join this world session? */
export function demoAllows(count, max) {
  return count < max;
}

export async function sha256Hex(text) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Secure context (HTTPS or localhost) is required for login');
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The value stored in client.json → auth.passwordSha256 (salted with the client id). */
export function passwordHash(clientId, password) {
  return sha256Hex(`${clientId}:${password}`);
}

export async function checkCredentials(client, username, password) {
  if (!client.auth) return true;
  if (String(username).trim().toLowerCase() !== client.auth.username.trim().toLowerCase()) return false;
  if (client.auth.passwordSha256) return (await passwordHash(client.id, password)) === client.auth.passwordSha256;
  return password === client.auth.password;
}

/** Remember-me token: changes whenever the username or password in client.json changes. */
export function sessionToken(client) {
  const secret = client.auth.passwordSha256 || `plain:${client.auth.password}`;
  return sha256Hex(`dw-login-v1|${client.id}|${client.auth.username.toLowerCase()}|${secret}`);
}

/* ------------------------------------------------------------------ browser side */

const LS_CLIENT = 'dw.client';
const LS_LAST_SEEN = 'dw.lastSeenTime';
const lsAuthKey = (id) => `dw.auth.${id}`;

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

let CURRENT = null; // { client, serverMs }

/** Fetch + validate this page's client.json (network first, so date/password changes apply at once). */
export async function loadClient() {
  const { id, fromUrl } = resolveClientId(window.location.search, ls.get(LS_CLIENT));
  const url = `clients/${id}/client.json`;
  let res;
  try {
    res = await fetch(url, { cache: 'no-store' });
  } catch (err) {
    throw new Error(`Cannot load ${url} — ${err.message}`);
  }
  if (!res.ok) {
    if (!fromUrl && id !== DEMO_CLIENT_ID && res.status === 404) ls.del(LS_CLIENT); // remembered client was removed
    throw new Error(`Client "${id}" not found (${url} → HTTP ${res.status}). Check the link: ?client=<id>`);
  }
  const serverMs = Date.parse(res.headers.get('date') || '');
  const client = validateClient(await res.json(), id);
  if (fromUrl && client.plan !== 'demo') ls.set(LS_CLIENT, id);
  CURRENT = { client, serverMs };
  return client;
}

export function currentClient() { return CURRENT?.client ?? null; }

/** Evaluate the license now (server time when we have it, never earlier than the newest time seen). */
export function checkLicense(client = currentClient()) {
  const now = trustedNow({ serverMs: CURRENT?.serverMs, localMs: Date.now(), lastSeenMs: Number(ls.get(LS_LAST_SEEN)) || 0 });
  ls.set(LS_LAST_SEEN, String(now));
  return { ...evaluateLicense(client, now), now };
}

export async function isLoggedIn(client = currentClient()) {
  if (!client?.auth) return true;
  const saved = ls.get(lsAuthKey(client.id));
  return !!saved && saved === (await sessionToken(client));
}

export async function login(username, password, client = currentClient()) {
  const ok = await checkCredentials(client, username, password);
  if (ok && client.auth) ls.set(lsAuthKey(client.id), await sessionToken(client));
  return ok;
}

export function logout(client = currentClient()) {
  if (client) ls.del(lsAuthKey(client.id));
}

/** Forget the remembered client on this PC (next visit without ?client= opens the demo). */
export function forgetClient() {
  ls.del(LS_CLIENT);
}
