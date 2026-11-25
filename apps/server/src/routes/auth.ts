import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { eq, users } from '@hort/db';
import { resolveLocale } from '@hort/i18n';
import {
  apiErrorSchema,
  authResponseSchema,
  authStatusSchema,
  loginRequestSchema,
  registerRequestSchema,
  sessionResponseSchema,
  SESSION_COOKIE,
} from '@hort/shared';
import type { Context } from 'hono';

import type { AppEnv } from '../app.js';
import { clearSessionCookie, readSessionCookie, writeSessionCookie } from '../auth/cookies.js';
import { hasUsers, isRegistrationOpen } from '../auth/instance.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../auth/password.js';
import { RateLimiter } from '../auth/rate-limit.js';
import { clientIp } from '../auth/request-info.js';
import { createSession, deleteSession } from '../auth/sessions.js';
import { toApiUser } from '../auth/users.js';
import { AppError } from '../errors.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

const jsonError = (description: string) => ({
  description,
  content: { 'application/json': { schema: apiErrorSchema } },
});
const json = <T>(schema: T, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

const statusRoute = createRoute({
  method: 'get',
  path: '/auth/status',
  tags: ['Auth'],
  summary: 'Registration state of this instance',
  responses: { 200: json(authStatusSchema, 'Current registration state.') },
});

const registerRoute = createRoute({
  method: 'post',
  path: '/auth/register',
  tags: ['Auth'],
  summary: 'Create an account and sign in',
  description:
    'The first account on an instance becomes the administrator. Afterwards registration is closed unless an administrator opens it.',
  request: {
    body: { required: true, content: { 'application/json': { schema: registerRequestSchema } } },
  },
  responses: {
    201: json(authResponseSchema, 'Account created; the session cookie is set.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    403: jsonError(
      'Registration is closed (REGISTRATION_CLOSED) or cross-origin request (FORBIDDEN).',
    ),
    409: jsonError('The email is already registered (EMAIL_TAKEN).'),
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

const loginRoute = createRoute({
  method: 'post',
  path: '/auth/login',
  tags: ['Auth'],
  summary: 'Sign in with email and password',
  request: {
    body: { required: true, content: { 'application/json': { schema: loginRequestSchema } } },
  },
  responses: {
    200: json(authResponseSchema, 'Signed in; the session cookie is set.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Wrong email or password (INVALID_CREDENTIALS).'),
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

const logoutRoute = createRoute({
  method: 'post',
  path: '/auth/logout',
  tags: ['Auth'],
  summary: 'Sign out and end the current session',
  responses: { 204: { description: 'Signed out (also when no session existed).' } },
});

const meRoute = createRoute({
  method: 'get',
  path: '/auth/me',
  tags: ['Auth'],
  summary: 'The signed-in user',
  security: [{ session: [] }],
  responses: {
    200: json(authResponseSchema, 'The current user.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const sessionRoute = createRoute({
  method: 'get',
  path: '/auth/session',
  tags: ['Auth'],
  summary: 'Current session (signed-in user or null)',
  description:
    'Like `/auth/me`, but answers `200` with `user: null` when signed out, so browsers do not log an error.',
  responses: { 200: json(sessionResponseSchema, 'The current user, or null.') },
});

function enforceLimit(c: Context<AppEnv>, limiter: RateLimiter, key: string): void {
  const result = limiter.hit(key);
  if (!result.allowed) {
    c.header('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
    throw new AppError('RATE_LIMITED', 'Too many attempts');
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'SQLITE_CONSTRAINT_UNIQUE';
}

export function authRoutes() {
  const loginLimiter = new RateLimiter(10, FIFTEEN_MINUTES);
  const registerLimiter = new RateLimiter(10, ONE_HOUR);

  const router = new OpenAPIHono<AppEnv>();

  router.openAPIRegistry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: SESSION_COOKIE,
    description: `Session cookie set by login/register (named \`__Host-${SESSION_COOKIE}\` over HTTPS).`,
  });

  router.openapi(statusRoute, (c) => {
    const { db } = c.var.deps;
    return c.json({ setupRequired: !hasUsers(db), registrationOpen: isRegistrationOpen(db) }, 200);
  });

  router.openapi(registerRoute, async (c) => {
    const { db } = c.var.deps;
    enforceLimit(c, registerLimiter, clientIp(c));

    const body = c.req.valid('json');
    if (!isRegistrationOpen(db)) throw new AppError('REGISTRATION_CLOSED');

    const passwordHash = await hashPassword(body.password);
    const locale = body.locale ?? resolveLocale(c.req.header('accept-language'));

    let user;
    try {
      // better-sqlite3 transactions are synchronous, so the check-and-insert is atomic:
      // two concurrent first registrations cannot both become admin.
      user = db.transaction((tx) => {
        const first = tx.select({ id: users.id }).from(users).limit(1).get() === undefined;
        if (!first && !isRegistrationOpen(tx)) throw new AppError('REGISTRATION_CLOSED');
        return tx
          .insert(users)
          .values({ email: body.email, passwordHash, locale, role: first ? 'admin' : 'user' })
          .returning()
          .get();
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError('EMAIL_TAKEN');
      throw error;
    }

    const session = createSession(db, user.id, c.req.header('user-agent'));
    writeSessionCookie(c, session.token, session.expiresAt);
    return c.json({ user: toApiUser(user) }, 201);
  });

  router.openapi(loginRoute, async (c) => {
    const { db } = c.var.deps;
    const { email, password } = c.req.valid('json');
    const limitKey = `${clientIp(c)}|${email}`;
    enforceLimit(c, loginLimiter, limitKey);

    const user = db.select().from(users).where(eq(users.email, email)).get();
    const valid = user
      ? await verifyPassword(user.passwordHash, password)
      : await verifyAgainstDummy(password);
    if (!user || !valid) throw new AppError('INVALID_CREDENTIALS');

    loginLimiter.reset(limitKey);
    const session = createSession(db, user.id, c.req.header('user-agent'));
    writeSessionCookie(c, session.token, session.expiresAt);
    return c.json({ user: toApiUser(user) }, 200);
  });

  router.openapi(logoutRoute, (c) => {
    const token = readSessionCookie(c);
    if (token) deleteSession(c.var.deps.db, token);
    clearSessionCookie(c);
    return c.body(null, 204);
  });

  router.openapi(sessionRoute, (c) => {
    const { user } = c.var;
    return c.json({ user: user ? toApiUser(user) : null }, 200);
  });

  router.openapi(meRoute, (c) => {
    const { user } = c.var;
    if (!user) throw new AppError('UNAUTHORIZED');
    return c.json({ user: toApiUser(user) }, 200);
  });

  return router;
}
