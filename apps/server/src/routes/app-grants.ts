import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { eq, users } from '@hort/db';
import {
  appGrantExchangeSchema,
  appGrantRequestSchema,
  appGrantResponseSchema,
  authResponseSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { AppGrants, appRedirect, loopbackRedirect } from '../auth/app-grants.js';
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

export function appGrantRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  const grants = new AppGrants();
  const limiter = new RateLimiter(30, 15 * 60 * 1000);

  router.openapi(grantRoute, (c) => {
    const user = requireUser(c);
    if (!c.var.session) throw new AppError('FORBIDDEN', 'Needs a browser session');
    const body = c.req.valid('json');
    const code = grants.issue(user.id, body.challenge);
    const target =
      body.port === undefined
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

  return router;
}
