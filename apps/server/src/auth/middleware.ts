import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';
import { readSessionCookie, writeSessionCookie } from './cookies.js';
import { expectedOrigin } from './request-info.js';
import { validateSession } from './sessions.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for cookie-authenticated requests: state-changing requests from a
 * browser must come from our own origin. Non-browser clients send no Origin header.
 */
export const originCheck = createMiddleware<AppEnv>(async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method)) {
    const origin = c.req.header('origin');
    const fetchSite = c.req.header('sec-fetch-site');
    const crossSite =
      fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none';
    if (
      (origin !== undefined && origin !== expectedOrigin(c)) ||
      (origin === undefined && crossSite)
    ) {
      throw new AppError('FORBIDDEN', 'Cross-origin request rejected');
    }
  }
  await next();
});

/** Resolves the session cookie to `c.var.user` / `c.var.session` (both `null` when signed out). */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set('user', null);
  c.set('session', null);

  const token = readSessionCookie(c);
  if (token) {
    const result = validateSession(c.var.deps.db, token);
    if (result) {
      c.set('user', result.user);
      c.set('session', result.session);
      if (result.refreshed) writeSessionCookie(c, token, result.session.expiresAt);
    }
  }
  await next();
});
