/**
 * Doodle World — saved characters (IndexedDB, inside the client's browser).
 *
 * Every drawing that arrives from a phone is saved here BEFORE it is deleted
 * from Supabase, so the world keeps its characters across page reloads,
 * browser restarts and power cuts. Nothing in this store ever leaves the PC.
 *
 * Record: { id, worldId, type, name, blob, createdAt }
 * The store mirrors the live world: when the 30-character FIFO rule evicts
 * the oldest character, its record is deleted too.
 */

import { logDiagnostic } from './errors.js';

const DB_NAME = 'doodle-world';
const DB_VERSION = 1;
const STORE = 'characters';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'id' });
        os.createIndex('worldId', 'worldId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked by another tab'));
  }).catch((err) => { dbPromise = null; throw err; });
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const os = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(os)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('transaction aborted'));
  }));
}

const reqP = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

/** Ask the browser not to evict our data under storage pressure (best effort). */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted && await navigator.storage.persisted()) return true;
    return await navigator.storage?.persist?.() ?? false;
  } catch { return false; }
}

export async function saveCharacter(record) {
  await tx('readwrite', (os) => reqP(os.put(record)));
  return record.id;
}

/** All saved characters of a world, oldest first. */
export async function listCharacters(worldId) {
  const rows = await tx('readonly', (os) => reqP(os.index('worldId').getAll(worldId)));
  return (rows || []).sort((a, b) => a.createdAt - b.createdAt);
}

export async function deleteCharacter(id) {
  try {
    await tx('readwrite', (os) => reqP(os.delete(id)));
  } catch (err) {
    logDiagnostic('warn', 'store', 'Could not delete saved character', { error: String(err) });
  }
}

export async function clearWorld(worldId) {
  const rows = await listCharacters(worldId);
  await tx('readwrite', (os) => Promise.all(rows.map((r) => reqP(os.delete(r.id)))));
  return rows.length;
}

export async function clearAll() {
  await tx('readwrite', (os) => reqP(os.clear()));
}

export async function countByWorld() {
  const rows = await tx('readonly', (os) => reqP(os.getAll()));
  const out = {};
  for (const r of rows || []) out[r.worldId] = (out[r.worldId] || 0) + 1;
  return out;
}
