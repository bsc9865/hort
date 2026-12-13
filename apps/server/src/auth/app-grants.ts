import { APP_CALLBACK_SCHEME, EXTENSION_DONE_PATH } from '@hort/shared';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** A code must be exchanged within this time. */
const GRANT_MS = 5 * 60 * 1000;
const GRANT_MAX = 1000;

/** What a code can be exchanged for: a session (apps) or an API token (the extension). */
export type GrantPurpose = 'session' | 'token';

interface Grant {
  userId: string;
  challenge: string;
  createdAt: number;
  purpose: GrantPurpose;
  /** Shown on the confirmation page; names the extension's token. */
  name: string;
}

/**
 * One-time codes for signing an app in through the browser (ADR 0083), kept in memory like
 * single sign-on's pending logins: a restart only means "please try again".
 */
export class AppGrants {
  private readonly items = new Map<string, Grant>();

  issue(
    userId: string,
    challenge: string,
    now = Date.now(),
    purpose: GrantPurpose = 'session',
    name = '',
  ): string {
    for (const [code, grant] of this.items) {
      if (now - grant.createdAt > GRANT_MS) this.items.delete(code);
    }
    if (this.items.size >= GRANT_MAX) {
      const oldest = this.items.keys().next().value;
      if (oldest !== undefined) this.items.delete(oldest);
    }
    const code = randomBytes(32).toString('base64url');
    this.items.set(code, { userId, challenge, createdAt: now, purpose, name });
    return code;
  }

  /** The user id when code and verifier match; the code is spent either way. */
  redeem(code: string, verifier: string, now = Date.now()): string | null {
    return this.redeemFor('session', code, verifier, now)?.userId ?? null;
  }

  /**
   * The grant when code, verifier and purpose match: a code for a session never yields a token
   * and the other way round. The code is spent either way.
   */
  redeemFor(
    purpose: GrantPurpose,
    code: string,
    verifier: string,
    now = Date.now(),
  ): { userId: string; name: string } | null {
    const grant = this.items.get(code);
    this.items.delete(code);
    if (grant?.purpose !== purpose || now - grant.createdAt > GRANT_MS) return null;
    const expected = Buffer.from(grant.challenge);
    const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
    return expected.length === actual.length && timingSafeEqual(expected, actual)
      ? { userId: grant.userId, name: grant.name }
      : null;
  }
}

/** Only the app's own listener on this computer, never another host. */
/** Back to the iPhone app (ADR 0087). */
export function appRedirect(code: string, state: string): string {
  const url = new URL(`${APP_CALLBACK_SCHEME}://callback`);
  url.searchParams.set('code', code);
  url.searchParams.set('state', state);
  return url.toString();
}

/** To the page on this server that the browser extension watches for (ADR 0102). */
export function extensionRedirect(code: string, state: string): string {
  const fragment = new URLSearchParams({ code, state });
  return `${EXTENSION_DONE_PATH}#${fragment.toString()}`;
}

export function loopbackRedirect(port: number, code: string, state: string): string {
  const url = new URL(`http://127.0.0.1:${String(port)}/callback`);
  url.searchParams.set('code', code);
  url.searchParams.set('state', state);
  return url.toString();
}
