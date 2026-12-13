import {
  API_TOKEN_PREFIX,
  apiErrorSchema,
  EXTENSION_CALLBACK,
  EXTENSION_DONE_PATH,
  type ErrorCode,
} from '@hort/shared';
import { z } from 'zod';
import type { Connection } from './settings.js';

/**
 * "Connect with Hort" (ADR 0102): the extension opens Hort's confirmation page; after the user
 * confirms, Hort sends the tab to `EXTENSION_DONE_PATH` with a one-time code in the fragment.
 * The background worker sees that address (it has access to the server's host), exchanges the
 * code together with the PKCE verifier – which never left the extension – for an API token and
 * closes the tab.
 */

/** How long a started connection waits for the confirmation (the server's code lives 5 min). */
export const PAIRING_MS = 10 * 60 * 1000;

export const pendingPairingSchema = z.object({
  serverUrl: z.string().min(1),
  verifier: z.string().min(43),
  state: z.string().min(16),
  createdAt: z.number(),
  /** Set when the exchange failed; the options page shows it. */
  error: z.string().optional(),
});
export type PendingPairing = z.infer<typeof pendingPairingSchema>;

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** 32 random bytes, base64url: a PKCE verifier (RFC 7636) or a state value. */
export function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** BASE64URL(SHA-256(verifier)), as RFC 7636 (S256). */
export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

/** The confirmation page on the server. */
export function connectUrl(
  serverUrl: string,
  params: { challenge: string; state: string; name: string },
): string {
  const url = new URL('/connect-app', serverUrl);
  url.searchParams.set('callback', EXTENSION_CALLBACK);
  url.searchParams.set('challenge', params.challenge);
  url.searchParams.set('state', params.state);
  url.searchParams.set('name', params.name);
  return url.toString();
}

/**
 * The one-time code when `tabUrl` is the server's "connected" page for this pairing: same
 * origin, the right path and the state the extension made up. Anything else is ignored.
 */
export function pairingCode(
  tabUrl: string,
  pending: PendingPairing | null,
  now = Date.now(),
): string | null {
  if (!pending || pending.error !== undefined || now - pending.createdAt > PAIRING_MS) return null;
  let url: URL;
  try {
    url = new URL(tabUrl);
  } catch {
    // Not an address (e.g. an empty tab); nothing to do.
    return null;
  }
  if (url.origin !== pending.serverUrl || url.pathname !== EXTENSION_DONE_PATH) return null;
  const params = new URLSearchParams(url.hash.slice(1));
  const code = params.get('code');
  return code && params.get('state') === pending.state ? code : null;
}

/** Only the token is needed; lenient about the other fields of the answer. */
const tokenResponseSchema = z.object({ token: z.string().startsWith(API_TOKEN_PREFIX) });

/** Exchanges the code for an API token; throws the API error code (or NETWORK). */
export async function exchangeCode(
  pending: PendingPairing,
  code: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<Connection> {
  let res: Response;
  try {
    res = await fetchImpl(`${pending.serverUrl}/api/auth/app-grants/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, verifier: pending.verifier }),
      credentials: 'omit',
    });
  } catch (cause) {
    throw new PairingError('NETWORK', { cause });
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = apiErrorSchema.safeParse(body);
    throw new PairingError(parsed.success ? parsed.data.error.code : 'INTERNAL');
  }
  const parsed = tokenResponseSchema.safeParse(body);
  if (!parsed.success) throw new PairingError('INTERNAL');
  return { serverUrl: pending.serverUrl, token: parsed.data.token };
}

export class PairingError extends Error {
  constructor(
    readonly code: ErrorCode | 'NETWORK',
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'PairingError';
  }
}
