import { z } from 'zod';

/**
 * Signing an app in through the browser (ADR 0083): the app opens Hort's "connect" page, the
 * signed-in user confirms, the browser is sent back to the app on 127.0.0.1 with a one-time
 * code, and the app exchanges the code (with its PKCE verifier) for a session.
 */
const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/);

export const appGrantRequestSchema = z
  .object({
    /** Port of the app's loopback listener (RFC 8252). */
    port: z.number().int().min(1024).max(65535),
    /** BASE64URL(SHA-256(verifier)). */
    challenge: base64url.length(43),
    /** Echoed back to the app unchanged. */
    state: base64url.min(16).max(128),
    /** Shown on the confirmation page and in the session list, e.g. "Hort Desktop (macOS)". */
    name: z.string().trim().min(1).max(100),
  })
  .meta({ id: 'AppGrantRequest' });
export type AppGrantRequest = z.infer<typeof appGrantRequestSchema>;

export const appGrantResponseSchema = z
  .object({
    /** Where the browser goes next: the app's loopback address with code and state. */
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
