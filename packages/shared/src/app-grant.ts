import { z } from 'zod';

/**
 * Signing an app in through the browser (ADR 0083): the app opens Hort's "connect" page, the
 * signed-in user confirms, the browser is sent back to the app – on 127.0.0.1 (computers) or to
 * `hort-app://callback` (the iPhone app, ADR 0087) – with a one-time code, and the app exchanges
 * the code (with its PKCE verifier) for a session.
 */
export const APP_CALLBACK_SCHEME = 'hort-app';

/**
 * The browser extension (ADR 0102): the browser goes to a page on the server itself, where the
 * extension reads the code from the address and exchanges it for an API token.
 */
export const EXTENSION_CALLBACK = 'extension';
/** That page; the code and state follow in the fragment, so they never reach a server log. */
export const EXTENSION_DONE_PATH = '/extension-connected';

const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/);

export const appGrantRequestSchema = z
  .object({
    /** Port of the app's loopback listener (RFC 8252); computers. */
    port: z.number().int().min(1024).max(65535).optional(),
    /**
     * `hort-app`: back to the iPhone app (its system sign-in window hands the code only to the
     * app that opened it). `extension`: to `EXTENSION_DONE_PATH` on this server, for the browser
     * extension, which exchanges the code for an API token. Exactly one of `port` and `callback`.
     */
    callback: z.enum([APP_CALLBACK_SCHEME, EXTENSION_CALLBACK]).optional(),
    /** BASE64URL(SHA-256(verifier)). */
    challenge: base64url.length(43),
    /** Echoed back to the app unchanged. */
    state: base64url.min(16).max(128),
    /** Shown on the confirmation page and in the session list, e.g. "Hort Desktop (macOS)". */
    name: z.string().trim().min(1).max(100),
  })
  .refine((value) => (value.port === undefined) !== (value.callback === undefined), {
    error: 'Give either port or callback',
    path: ['port'],
  })
  .meta({ id: 'AppGrantRequest' });
export type AppGrantRequest = z.infer<typeof appGrantRequestSchema>;

export const appGrantResponseSchema = z
  .object({
    /** Where the browser goes next: the app's address with code and state. */
    redirect: z.string(),
  })
  .meta({ id: 'AppGrantResponse' });

export const appGrantExchangeSchema = z
  .object({
    code: base64url.min(16).max(128),
    verifier: base64url.min(43).max(128),
  })
  .meta({ id: 'AppGrantExchange' });
export type AppGrantExchange = z.infer<typeof appGrantExchangeSchema>;
