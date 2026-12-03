import { z } from 'zod';
import { isDesktop } from './desktop.js';

/**
 * Offline reading (ADR 0079): on request, per device, the reader view of pinned and unread
 * archived bookmarks is kept in the browser's Cache Storage. The service worker answers
 * `/api/bookmarks/{id}/reader` from it only when the server cannot be reached.
 */
export const OFFLINE_CACHE = 'hort-offline-v1';
const INDEX_URL = '/offline-index.json';
const ENABLED_KEY = 'hort.offlineReading';
const SYNCED_KEY = 'hort.offlineSyncedAt';
/** Most articles kept per device. */
export const OFFLINE_MAX = 100;
/** Automatic refresh at most this often (on app start). */
const REFRESH_MS = 6 * 60 * 60 * 1000;

export const offlineEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  pinned: z.boolean(),
});
export type OfflineEntry = z.infer<typeof offlineEntrySchema>;
const indexSchema = z.object({ savedAt: z.string(), items: z.array(offlineEntrySchema) });
export type OfflineIndex = z.infer<typeof indexSchema>;

const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      // Storage blocked (private mode): offline reading is simply off.
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // Storage blocked: nothing to remember.
    }
  },
};

// The desktop app keeps everything it loaded instead (ADR 0083).
export const offlineSupported = () => typeof caches !== 'undefined' && !isDesktop;
export const offlineEnabled = () => storage.get(ENABLED_KEY) === '1';

export function setOfflineEnabled(on: boolean) {
  storage.set(ENABLED_KEY, on ? '1' : null);
  if (!on) storage.set(SYNCED_KEY, null);
}

/** What is kept on this device, or null. */
export async function offlineIndex(): Promise<OfflineIndex | null> {
  if (!offlineSupported()) return null;
  const cache = await caches.open(OFFLINE_CACHE);
  const response = await cache.match(INDEX_URL);
  if (!response) return null;
  const parsed = indexSchema.safeParse(await response.json());
  return parsed.success ? parsed.data : null;
}

/** Forgets everything kept for offline reading (turning it off, signing out). */
export async function clearOffline(): Promise<void> {
  storage.set(SYNCED_KEY, null);
  if (offlineSupported()) await caches.delete(OFFLINE_CACHE);
}

const listSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      url: z.string(),
      pinned: z.boolean(),
      archive: z.object({ readable: z.boolean().optional() }).nullable(),
    }),
  ),
});

async function list(query: string): Promise<OfflineEntry[]> {
  const res = await fetch(
    `/api/bookmarks?${new URLSearchParams({ q: query, limit: '100' }).toString()}`,
    {
      credentials: 'same-origin',
    },
  );
  if (!res.ok) throw new Error(`Bookmark list failed (${String(res.status)})`);
  // Only articles with a reader view (others would answer 404).
  return listSchema
    .parse(await res.json())
    .items.filter((item) => item.archive?.readable === true)
    .map(({ id, title, url, pinned }) => ({ id, title, url, pinned }));
}

/**
 * Refreshes the articles kept offline: pinned first, then unread, newest first, up to
 * OFFLINE_MAX; articles no longer in the set are dropped.
 */
export async function syncOffline(): Promise<OfflineIndex> {
  const [pinned, unread] = await Promise.all([
    list('is:pinned is:archived'),
    list('is:unread is:archived'),
  ]);
  const chosen = new Map<string, OfflineEntry>();
  for (const item of [...pinned, ...unread]) {
    if (chosen.size >= OFFLINE_MAX) break;
    if (!chosen.has(item.id)) chosen.set(item.id, item);
  }
  const cache = await caches.open(OFFLINE_CACHE);
  const kept: OfflineEntry[] = [];
  for (const item of chosen.values()) {
    const url = `/api/bookmarks/${encodeURIComponent(item.id)}/reader`;
    const res = await fetch(url, { credentials: 'same-origin' });
    // No reader view (yet): not available offline either.
    if (!res.ok) continue;
    await cache.put(url, res);
    kept.push(item);
  }
  const keep = new Set(kept.map((item) => `/api/bookmarks/${encodeURIComponent(item.id)}/reader`));
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (path !== INDEX_URL && !keep.has(path)) await cache.delete(request);
  }
  const index: OfflineIndex = { savedAt: new Date().toISOString(), items: kept };
  await cache.put(
    INDEX_URL,
    new Response(JSON.stringify(index), { headers: { 'content-type': 'application/json' } }),
  );
  storage.set(SYNCED_KEY, String(Date.now()));
  return index;
}

/** On app start: refreshes when switched on and the last refresh is old enough. */
export async function refreshOfflineIfDue(): Promise<void> {
  if (!offlineEnabled() || !offlineSupported() || !navigator.onLine) return;
  const last = Number(storage.get(SYNCED_KEY) ?? 0);
  if (Date.now() - last < REFRESH_MS) return;
  await syncOffline();
}
