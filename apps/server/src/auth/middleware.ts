import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';
import { validateApiToken } from './api-tokens.js';
import { readSessionCookie, writeSessionCookie } from './cookies.js';
import { expectedOrigin } from './request-info.js';
import { validateSession } from './sessions.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The token of an `Authorization: Bearer <token>` header, or `null`. */
function bearerToken(header: string | undefined): string | null {
  const match = header ? /^Bearer\s+(\S+)\s*$/i.exec(header) : null;
  return match?.[1] ?? null;
}

/**
 * What an API token may do: `read` only safe methods; account and token management need a real
 * sign-in whatever the scope (a leaked token must not be able to mint new tokens or lock the user
 * out). `GET /auth/me` stays open so clients can check their token.
 */
export function tokenAllows(scope: 'read' | 'write', method: string, path: string): boolean {
  const route = path.replace(/^\/api(?=\/)/, '');
  if (route.startsWith('/tokens')) return false;
  // MCP (ADR 0053): read tokens may POST; each tool call is checked again as an API request.
  if (route === '/mcp') return true;
  if (route.startsWith('/auth/') && !(method === 'GET' && route === '/auth/me')) return false;
  return scope === 'write' || SAFE_METHODS.has(method);
}

/**
 * CSRF protection for cookie-authenticated requests: state-changing requests from a
 * browser must come from our own origin. Non-browser clients send no Origin header.
 */
export const originCheck = createMiddleware<AppEnv>(async (c, next) => {
  // Token requests carry no ambient credentials (cookies are ignored for them): no CSRF risk.
  // Browser extensions send their own Origin, so the check would reject them.
  const tokenRequest = bearerToken(c.req.header('authorization')) !== null;
  // The extension's code exchange (ADR 0102) neither reads nor sets cookies: the one-time code
  // and the PKCE verifier only the extension knows are its credentials, so no CSRF risk either.
  const codeExchange = c.req.method === 'POST' && c.req.path === '/api/auth/app-grants/token';
  if (!tokenRequest && !codeExchange && !SAFE_METHODS.has(c.req.method)) {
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

/**
 * Resolves the API token (`Authorization: Bearer`) or else the session cookie to `c.var.user`
 * (`null` when signed out). With a token, cookies are ignored and an invalid token is rejected.
 */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set('user', null);
  c.set('session', null);
  c.set('apiToken', null);

  const bearer = bearerToken(c.req.header('authorization'));
  if (bearer !== null) {
    const result = validateApiToken(c.var.deps.db, bearer);
    if (!result) throw new AppError('UNAUTHORIZED', 'Invalid or expired API token');
    if (!tokenAllows(result.token.scope, c.req.method, c.req.path)) {
      throw new AppError('FORBIDDEN', 'Not allowed with this API token');
    }
    c.set('user', result.user);
    c.set('apiToken', result.token);
    await next();
    return;
  }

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
