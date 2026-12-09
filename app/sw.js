/**
 * Doodle World — service worker (spec §4).
 * Offline-first: versioned precache of the full app shell (generated list in
 * precache.json), runtime stale-while-revalidate for same-origin assets,
 * readiness checks, and a safe repair flow.
 *
 * Updates: bump APP_VERSION → new cache name → old caches deleted on activate
 * → clients notified. Customer configurations are never touched by updates.
 */

const APP_VERSION = 'v2.3.1-sketch';
const CACHE_NAME = `doodle-world-${APP_VERSION}`;
const PRECACHE_URL = 'precache.js';

self.importScripts(PRECACHE_URL);
// precache.json defines: self.PRECACHE_URLS = [...], self.APP_ASSET_VERSION = '...'

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Resilient install: cache one by one with a hard per-request timeout —
    // a single slow/redirecting URL must never stall the whole install.
    for (const url of self.PRECACHE_URLS) {
      try {
        await cache.add(new Request(resolve(url), { cache: 'reload', signal: AbortSignal.timeout(15000) }));
      } catch (err) {
        console.warn('[sw] precache failed for', url, String(err?.message || err));
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    for (const name of names) {
      if (name.startsWith('doodle-world-') && name !== CACHE_NAME) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) {
      client.postMessage({ type: 'SW_UPDATED', version: APP_VERSION });
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch cross-origin

  const precached = self.PRECACHE_URLS.includes(url.pathname.replace(/^\.?\//, '') ) ||
                    self.PRECACHE_URLS.includes(url.href) ||
                    self.PRECACHE_URLS.includes('./' + url.pathname.split('/').pop());

  // Client files (subscription dates, passwords): network-first so changes apply at once,
  // cached copy only when offline.
  if (url.pathname.includes('/clients/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const fresh = await fetch(req, { cache: 'no-store' });
        if (fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch {
        return (await cache.match(req)) || new Response('Offline', { status: 503 });
      }
    })());
    return;
  }

  // Precached shell assets: cache-first (deterministic offline).
  if (precached) {
    event.respondWith((async () => {
      const cached = await caches.match(req, { ignoreSearch: url.search === '' });
      if (cached) return cached;
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, fresh.clone());
        return fresh;
      } catch {
        return new Response('Offline and not cached', { status: 503 });
      }
    })());
    return;
  }

  // Everything else same-origin: stale-while-revalidate.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    const network = fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return cached || (await network) || new Response('Offline', { status: 503 });
  })());
});

async function collectReadiness() {
  const cache = await caches.open(CACHE_NAME);
  const missing = [];
  for (const url of self.PRECACHE_URLS) {
    const hit = await cache.match(resolve(url));
    if (!hit) missing.push(url);
  }
  return { type: 'READINESS', total: self.PRECACHE_URLS.length, missing, version: APP_VERSION };
}

function resolve(url) {
  return new URL(url, self.location.href).href;
}

async function recacheMissing() {
  const cache = await caches.open(CACHE_NAME);
  const missing = [];
  for (const url of self.PRECACHE_URLS) {
    const hit = await cache.match(resolve(url));
    if (!hit) missing.push(url);
  }
  for (const url of missing) {
    try {
      await cache.add(new Request(resolve(url), { cache: 'reload', signal: AbortSignal.timeout(15000) }));
    } catch (err) {
      console.warn('[sw] recache failed for', url);
    }
  }
  const still = [];
  for (const url of self.PRECACHE_URLS) {
    const hit = await cache.match(resolve(url));
    if (!hit) still.push(url);
  }
  return { type: 'RECACHE_DONE', total: self.PRECACHE_URLS.length, missing: still, version: APP_VERSION };
}

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  const reply = (data) => event.source?.postMessage(data) ?? event.waitUntil(Promise.resolve());
  if (msg.type === 'CHECK_READINESS') {
    event.waitUntil(collectReadiness().then((res) => {
      event.source?.postMessage(res);
    }));
  } else if (msg.type === 'RECACHE') {
    event.waitUntil(recacheMissing().then((res) => {
      event.source?.postMessage(res);
    }));
  } else if (msg.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
