import { APP_CALLBACK_SCHEME } from '@hort/shared';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** A code must be exchanged within this time. */
const GRANT_MS = 5 * 60 * 1000;
const GRANT_MAX = 1000;

interface Grant {
  userId: string;
  challenge: string;
  createdAt: number;
}

/**
 * One-time codes for signing an app in through the browser (ADR 0083), kept in memory like
 * single sign-on's pending logins: a restart only means "please try again".
 */
export class AppGrants {
  private readonly items = new Map<string, Grant>();

  issue(userId: string, challenge: string, now = Date.now()): string {
    for (const [code, grant] of this.items) {
      if (now - grant.createdAt > GRANT_MS) this.items.delete(code);
    }
    if (this.items.size >= GRANT_MAX) {
      const oldest = this.items.keys().next().value;
      if (oldest !== undefined) this.items.delete(oldest);
    }
    const code = randomBytes(32).toString('base64url');
    this.items.set(code, { userId, challenge, createdAt: now });
    return code;
  }

  /** The user id when code and verifier match; the code is spent either way. */
  redeem(code: string, verifier: string, now = Date.now()): string | null {
    const grant = this.items.get(code);
    this.items.delete(code);
    if (!grant || now - grant.createdAt > GRANT_MS) return null;
    const expected = Buffer.from(grant.challenge);
    const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
    return expected.length === actual.length && timingSafeEqual(expected, actual)
      ? grant.userId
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

export function loopbackRedirect(port: number, code: string, state: string): string {
  const url = new URL(`http://127.0.0.1:${String(port)}/callback`);
  url.searchParams.set('code', code);
  url.searchParams.set('state', state);
  return url.toString();
}
