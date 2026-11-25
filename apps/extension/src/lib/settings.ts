import { API_TOKEN_PREFIX } from '@hort/shared';
import { browser } from 'wxt/browser';
import { z } from 'zod';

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

/** Host permission pattern for the server, e.g. "https://hort.example.org/*". */
export const originPattern = (serverUrl: string) => `${serverUrl}/*`;

export async function loadConnection(): Promise<Connection | null> {
  const stored: Record<string, unknown> = await browser.storage.local.get(KEY);
  const parsed = connectionSchema.safeParse(stored[KEY]);
  return parsed.success ? parsed.data : null;
}

export async function saveConnection(connection: Connection): Promise<void> {
  await browser.storage.local.set({ [KEY]: connection });
}
