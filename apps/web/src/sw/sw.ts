/// <reference lib="webworker" />
/**
 * Hort's service worker (ADR 0024). It caches the app shell only — HTML, scripts, styles,
 * icons — so Hort starts instantly and offline. API responses (your data) are not cached here;
 * only articles the person keeps for offline reading (ADR 0079, cached by the page) are served
 * when the server cannot be reached.
 *
 * Built by the `serviceWorker()` plugin in vite.config.ts, which replaces the two placeholders
 * with the precache list and a version derived from it.
 */

// The WebWorker lib types `self` as a generic worker; this file runs as a service worker.
const sw = self as unknown as ServiceWorkerGlobalScope;

const PRECACHE = JSON.parse('__HORT_PRECACHE__') as string[];
const CACHE = 'hort-shell-__HORT_VERSION__';
const SHELL = '/index.html';
/** Kept articles (see lib/offline.ts; not imported, the worker is built on its own). */
const OFFLINE_CACHE = 'hort-offline-v1';

sw.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
  // No skipWaiting here: the page asks the user before switching (see lib/pwa.ts).
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('hort-shell-') && key !== CACHE) await caches.delete(key);
      }
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') void sw.skipWaiting();
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== sw.location.origin) return;
  // Offline reading (ADR 0079): the network first, the kept article only when it fails.
  if (/^\/api\/bookmarks\/[^/]+\/reader$/.test(url.pathname)) {
    event.respondWith(
      fetch(request).catch(async (error: unknown) => {
        const cache = await caches.open(OFFLINE_CACHE);
        const kept = await cache.match(url.pathname, { ignoreVary: true, ignoreSearch: true });
        if (kept) return kept;
        throw error;
      }),
    );
    return;
  }
  // Personal data stays out of the cache: the API always goes to the network.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    // Network first, so a reachable server always serves the current app.
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(SHELL)) ?? Response.error()),
    );
    return;
  }
  if (PRECACHE.includes(url.pathname)) {
    // Hashed, immutable files: cache first.
    event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request)));
  }
});
