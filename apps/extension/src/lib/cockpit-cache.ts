import { dashboardSchema, type Dashboard } from '@hort/shared';
import { browser } from 'wxt/browser';
import { z } from 'zod';

/** The last cockpit, so the new-tab page shows at once and offline (ADR 0031). */
const cacheSchema = z.object({
  serverUrl: z.string(),
  dashboard: dashboardSchema,
  savedAt: z.iso.datetime(),
});
export type CockpitCache = z.infer<typeof cacheSchema>;

const COCKPIT_KEY = 'cockpitCache';
const FAVICONS_KEY = 'faviconCache';
const TAB_KEY = 'newTabSelected';
/** Favicons kept as data URLs (they are small; assets never change under the same id). */
const FAVICONS_MAX = 1000;

export async function loadCockpitCache(serverUrl: string): Promise<CockpitCache | null> {
  const stored: Record<string, unknown> = await browser.storage.local.get(COCKPIT_KEY);
  const parsed = cacheSchema.safeParse(stored[COCKPIT_KEY]);
  // A cache from another server (the connection changed) is not shown.
  return parsed.success && parsed.data.serverUrl === serverUrl ? parsed.data : null;
}

export async function saveCockpitCache(serverUrl: string, dashboard: Dashboard): Promise<void> {
  const value: CockpitCache = { serverUrl, dashboard, savedAt: new Date().toISOString() };
  await browser.storage.local.set({ [COCKPIT_KEY]: value });
}

export async function loadFavicons(): Promise<Record<string, string>> {
  const stored: Record<string, unknown> = await browser.storage.local.get(FAVICONS_KEY);
  const parsed = z.record(z.string(), z.string()).safeParse(stored[FAVICONS_KEY]);
  return parsed.success ? parsed.data : {};
}

export async function saveFavicons(favicons: Record<string, string>): Promise<void> {
  const entries = Object.entries(favicons);
  await browser.storage.local.set({
    [FAVICONS_KEY]: Object.fromEntries(entries.slice(Math.max(0, entries.length - FAVICONS_MAX))),
  });
}

export async function loadSelectedTab(): Promise<string | null> {
  const stored: Record<string, unknown> = await browser.storage.local.get(TAB_KEY);
  const value = stored[TAB_KEY];
  return typeof value === 'string' ? value : null;
}

export async function saveSelectedTab(tabId: string): Promise<void> {
  await browser.storage.local.set({ [TAB_KEY]: tabId });
}
