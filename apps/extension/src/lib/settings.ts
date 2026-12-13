import { API_TOKEN_PREFIX } from '@hort/shared';
import { browser } from 'wxt/browser';
import { z } from 'zod';
import { syncConfigSchema, type SyncConfig } from './bookmark-sync.js';
import { pendingPairingSchema, type PendingPairing } from './pairing.js';

/** Connection settings, kept in the extension's local storage (never synced). */
export const connectionSchema = z.object({
  /** Origin of the Hort server, e.g. "https://hort.example.org" (no trailing slash). */
  serverUrl: z.string().min(1),
  token: z.string().startsWith(API_TOKEN_PREFIX),
});
export type Connection = z.infer<typeof connectionSchema>;

const KEY = 'connection';

/**
 * Normalizes what the user typed into an origin: adds https:// when no scheme is given,
 * drops paths. Returns null for anything that is not an http(s) address.
 */
export function normalizeServerUrl(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    // Not a URL at all; the caller shows a validation message.
    return null;
  }
}

/**
 * Host permission pattern for the server, e.g. "https://hort.example.org/*". Without the port:
 * Safari rejects match patterns with one, and in every browser a pattern without a port covers
 * all ports of that host.
 */
export function originPattern(serverUrl: string): string {
  const url = new URL(serverUrl);
  return `${url.protocol}//${url.hostname}/*`;
}

export async function loadConnection(): Promise<Connection | null> {
  const stored: Record<string, unknown> = await browser.storage.local.get(KEY);
  const parsed = connectionSchema.safeParse(stored[KEY]);
  return parsed.success ? parsed.data : null;
}

export async function saveConnection(connection: Connection): Promise<void> {
  await browser.storage.local.set({ [KEY]: connection });
}

export const PAIRING_KEY = 'pairing';

/** A started "Connect with Hort" (ADR 0102), or null. */
export async function loadPairing(): Promise<PendingPairing | null> {
  const stored: Record<string, unknown> = await browser.storage.local.get(PAIRING_KEY);
  const parsed = pendingPairingSchema.safeParse(stored[PAIRING_KEY]);
  return parsed.success ? parsed.data : null;
}

export async function savePairing(pairing: PendingPairing | null): Promise<void> {
  if (pairing === null) await browser.storage.local.remove(PAIRING_KEY);
  else await browser.storage.local.set({ [PAIRING_KEY]: pairing });
}

export const CONNECTION_KEY = KEY;

const SYNC_KEY = 'bookmarkSync';

/** The browser sync configuration (ADR 0070), or null when it is off. */
export async function loadSyncConfig(): Promise<SyncConfig | null> {
  const stored: Record<string, unknown> = await browser.storage.local.get(SYNC_KEY);
  const parsed = syncConfigSchema.safeParse(stored[SYNC_KEY]);
  return parsed.success ? parsed.data : null;
}

export async function saveSyncConfig(config: SyncConfig | null): Promise<void> {
  if (config === null) await browser.storage.local.remove(SYNC_KEY);
  else await browser.storage.local.set({ [SYNC_KEY]: config });
}
