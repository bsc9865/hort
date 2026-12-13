import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';
import { validateApiToken } from './api-tokens.js';
import { tokenAllows } from './middleware.js';
import type { RateLimiter } from './rate-limit.js';
import { clientIp } from './request-info.js';

const unauthorized = () =>
  new Response('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Hort", charset="UTF-8"' },
  });

/** The password of an `Authorization: Basic …` header, or `null`. */
export function basicPassword(header: string | undefined): string | null {
  const match = header ? /^Basic\s+(\S+)\s*$/i.exec(header) : null;
  if (!match?.[1]) return null;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  return colon === -1 ? null : decoded.slice(colon + 1);
}

/**
 * HTTP Basic auth for programs that cannot send a Bearer header (Floccus, ADR 0069; e-readers,
 * ADR 0103): any user name, an API token as password – never the account password, so a stolen
 * device setting cannot get past two-factor sign-in. The token's scope applies as for
 * `/bookmarks`. Only mounted on these protocol paths; the API itself ignores Basic.
 *
 * Wrong tokens count against `failures` per client address; once it is used up, further
 * attempts get 429 until the window ends (right ones still pass).
 */
export function basicTokenAuth(failures: RateLimiter) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const password = basicPassword(c.req.header('authorization'));
    if (password === null) return unauthorized();
    const result = validateApiToken(c.var.deps.db, password);
    if (!result) {
      const ip = clientIp(c);
      const state = failures.peek(ip);
      if (!state.allowed) {
        c.header('Retry-After', String(Math.ceil(state.retryAfterMs / 1000)));
        throw new AppError('RATE_LIMITED', 'Too many attempts');
      }
      failures.hit(ip);
      return unauthorized();
    }
    if (!tokenAllows(result.token.scope, c.req.method, '/bookmarks')) {
      throw new AppError('FORBIDDEN', 'Not allowed with this API token');
    }
    c.set('user', result.user);
    c.set('session', null);
    c.set('apiToken', result.token);
    await next();
  });
}
