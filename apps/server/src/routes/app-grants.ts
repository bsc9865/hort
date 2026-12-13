import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { eq, users } from '@hort/db';
import {
  createApiTokenResponseSchema,
  EXTENSION_CALLBACK,
  TOKEN_NAME_MAX_LENGTH,
  appGrantExchangeSchema,
  appGrantRequestSchema,
  appGrantResponseSchema,
  authResponseSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { createApiToken, toApiToken } from '../auth/api-tokens.js';
import { AppGrants, appRedirect, extensionRedirect, loopbackRedirect } from '../auth/app-grants.js';
import { writeSessionCookie } from '../auth/cookies.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { clientIp } from '../auth/request-info.js';
import { requireUser } from '../auth/require-user.js';
import { createSession } from '../auth/sessions.js';
import { toApiUser } from '../auth/users.js';
import { AppError } from '../errors.js';
import { json, jsonBody, jsonError, sessionSecurity } from './openapi.js';

const grantRoute = createRoute({
  method: 'post',
  path: '/auth/app-grants',
  tags: ['Auth'],
  summary: 'Let an app on this computer sign in as you',
  description:
    'Called by the "connect the app" page after the user confirmed (ADR 0083). Returns the loopback address (`http://127.0.0.1:<port>/callback`) with a one-time code that the app exchanges within five minutes. Needs a browser session.',
  security: sessionSecurity,
  request: jsonBody(appGrantRequestSchema),
  responses: {
    200: json(appGrantResponseSchema, 'Where to send the browser.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    403: jsonError('Not with an API token (FORBIDDEN).'),
  },
});

const exchangeRoute = createRoute({
  method: 'post',
  path: '/auth/app-grants/exchange',
  tags: ['Auth'],
  summary: 'Exchange an app sign-in code for a session',
  description:
    'The app sends the one-time code and its PKCE verifier; the answer sets the session cookie like a sign-in.',
  request: jsonBody(appGrantExchangeSchema),
  responses: {
    200: json(authResponseSchema, 'Signed in; the session cookie is set.'),
    400: jsonError('Unknown, used or expired code, or wrong verifier (APP_GRANT_INVALID).'),
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

const tokenRoute = createRoute({
  method: 'post',
  path: '/auth/app-grants/token',
  tags: ['Auth'],
  summary: 'Exchange a browser-extension code for an API token',
  description:
    'For grants requested with `callback: "extension"` (ADR 0102): the extension sends the one-time code and its PKCE verifier and receives a new API token (scope `write`), named after the grant and revocable under Settings → API tokens.',
  request: jsonBody(appGrantExchangeSchema),
  responses: {
    201: json(createApiTokenResponseSchema, 'The new token, including its value.'),
    400: jsonError('Unknown, used or expired code, or wrong verifier (APP_GRANT_INVALID).'),
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

export function appGrantRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  const grants = new AppGrants();
  const limiter = new RateLimiter(30, 15 * 60 * 1000);

  router.openapi(grantRoute, (c) => {
    const user = requireUser(c);
    if (!c.var.session) throw new AppError('FORBIDDEN', 'Needs a browser session');
    const body = c.req.valid('json');
    const forExtension = body.callback === EXTENSION_CALLBACK;
    const code = grants.issue(
      user.id,
      body.challenge,
      Date.now(),
      forExtension ? 'token' : 'session',
      body.name,
    );
    const target = forExtension
      ? extensionRedirect(code, body.state)
      : body.port === undefined
        ? appRedirect(code, body.state)
        : loopbackRedirect(body.port, code, body.state);
    return c.json({ redirect: target }, 200);
  });

  router.openapi(exchangeRoute, (c) => {
    enforceLimit(c, limiter, clientIp(c));
    const { db } = c.var.deps;
    const { code, verifier } = c.req.valid('json');
    const userId = grants.redeem(code, verifier);
    const user = userId ? db.select().from(users).where(eq(users.id, userId)).get() : undefined;
    if (!user) throw new AppError('APP_GRANT_INVALID');
    const session = createSession(db, user.id, c.req.header('user-agent'));
    writeSessionCookie(c, session.token, session.expiresAt);
    return c.json({ user: toApiUser(user) }, 200);
  });

  router.openapi(tokenRoute, (c) => {
    enforceLimit(c, limiter, clientIp(c));
    const { db } = c.var.deps;
    const { code, verifier } = c.req.valid('json');
    const grant = grants.redeemFor('token', code, verifier);
    const user = grant
      ? db.select({ id: users.id }).from(users).where(eq(users.id, grant.userId)).get()
      : undefined;
    if (!grant || !user) throw new AppError('APP_GRANT_INVALID');
    const { row, token } = createApiToken(db, user.id, {
      name: grant.name.slice(0, TOKEN_NAME_MAX_LENGTH),
      scope: 'write',
    });
    return c.json({ ...toApiToken(row), token }, 201);
  });

  return router;
}
