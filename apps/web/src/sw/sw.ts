/// <reference lib="webworker" />
/**
 * Hort's service worker (ADR 0024). It caches the app shell only — HTML, scripts, styles,
 * icons — so Hort starts instantly and offline. API responses (your data) are never cached.
 *
 * Built by the `serviceWorker()` plugin in vite.config.ts, which replaces the two placeholders
 * with the precache list and a version derived from it.
 */

// The WebWorker lib types `self` as a generic worker; this file runs as a service worker.
const sw = self as unknown as ServiceWorkerGlobalScope;

const PRECACHE = JSON.parse('__HORT_PRECACHE__') as string[];
const CACHE = 'hort-shell-__HORT_VERSION__';
const SHELL = '/index.html';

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
