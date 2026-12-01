import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { eq, users } from '@hort/db';
import { resolveLocale } from '@hort/i18n';
import {
  authResponseSchema,
  authStatusSchema,
  loginRequestSchema,
  registerRequestSchema,
  sessionResponseSchema,
  SESSION_COOKIE,
  inviteCheckSchema,
  resetCheckSchema,
  resetPasswordRequestSchema,
  twoFactorChallengeSchema,
  twoFactorLoginRequestSchema,
} from '@hort/shared';
import { z } from 'zod';

import type { AppEnv } from '../app.js';
import { clearSessionCookie, readSessionCookie, writeSessionCookie } from '../auth/cookies.js';
import { hasUsers, isRegistrationOpen } from '../auth/instance.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../auth/password.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { clientIp } from '../auth/request-info.js';
import { createSession, deleteSession } from '../auth/sessions.js';
import { isTwoFactorEnabled, LoginChallenges, verifySecondFactor } from '../auth/two-factor.js';
import { toApiUser } from '../auth/users.js';
import { findLink, resetEmail, resetPassword, useLink } from '../admin/users.js';
import { AppError } from '../errors.js';
import { mailEnabled } from '../mail/settings.js';
import { loadSharingSettings } from '../sharing/settings.js';
import { loadOidcSettings, oidcEnabled, passwordsRestricted } from '../auth/oidc.js';
import { json, jsonError, security } from './openapi.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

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
    410: jsonError('The invite link is invalid, used or expired (LINK_INVALID).'),
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

const loginRoute = createRoute({
  method: 'post',
  path: '/auth/login',
  tags: ['Auth'],
  summary: 'Sign in with email and password',
  description:
    'With two-factor sign-in turned on, the answer is 202 with a `challenge`: send it with the code from the authenticator app (or a recovery code) to `POST /auth/login/2fa` within 5 minutes.',
  request: {
    body: { required: true, content: { 'application/json': { schema: loginRequestSchema } } },
  },
  responses: {
    200: json(authResponseSchema, 'Signed in; the session cookie is set.'),
    202: json(twoFactorChallengeSchema, 'Password correct; the second factor is needed.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Wrong email or password (INVALID_CREDENTIALS).'),
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

const loginTwoFactorRoute = createRoute({
  method: 'post',
  path: '/auth/login/2fa',
  tags: ['Auth'],
  summary: 'Finish signing in with the second factor',
  description:
    'A 6-digit code from the authenticator app or one of the recovery codes (each works once). After five wrong codes the challenge ends and the password is needed again.',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: twoFactorLoginRequestSchema } },
    },
  },
  responses: {
    200: json(authResponseSchema, 'Signed in; the session cookie is set.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError(
      'Wrong code (INVALID_TWO_FACTOR_CODE) or the challenge expired (TWO_FACTOR_EXPIRED).',
    ),
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

const tokenParam = z.object({ token: z.string().min(1).max(200) });

const inviteCheckRoute = createRoute({
  method: 'get',
  path: '/auth/invites/{token}',
  tags: ['Auth'],
  summary: 'Check an invite link',
  request: { params: tokenParam },
  responses: { 200: json(inviteCheckSchema, 'Whether the invite can still be used.') },
});

const resetCheckRoute = createRoute({
  method: 'get',
  path: '/auth/reset/{token}',
  tags: ['Auth'],
  summary: 'Check a password reset link',
  request: { params: tokenParam },
  responses: { 200: json(resetCheckSchema, 'Whether the link is valid, and for which account.') },
});

const resetPasswordRoute = createRoute({
  method: 'post',
  path: '/auth/reset-password',
  tags: ['Auth'],
  summary: 'Set a new password with a reset link',
  description:
    'Reset links are created by an administrator (Hort sends no email). All sessions of the account end; sign in afterwards (two-factor sign-in stays on).',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: resetPasswordRequestSchema } },
    },
  },
  responses: {
    204: { description: 'Password changed.' },
    400: jsonError('Invalid password (VALIDATION_FAILED).'),
    410: jsonError('The link is invalid, used or expired (LINK_INVALID).'),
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
  security,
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

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'SQLITE_CONSTRAINT_UNIQUE';
}

export function authRoutes() {
  const loginLimiter = new RateLimiter(10, FIFTEEN_MINUTES);
  const registerLimiter = new RateLimiter(10, ONE_HOUR);
  const twoFactorLimiter = new RateLimiter(10, FIFTEEN_MINUTES);
  const challenges = new LoginChallenges();

  const router = new OpenAPIHono<AppEnv>();

  router.openAPIRegistry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: SESSION_COOKIE,
    description: `Session cookie set by login/register (named \`__Host-${SESSION_COOKIE}\` over HTTPS).`,
  });

  router.openapi(statusRoute, (c) => {
    const { db } = c.var.deps;
    return c.json(
      {
        setupRequired: !hasUsers(db),
        registrationOpen: isRegistrationOpen(db),
        mailEnabled: mailEnabled(db),
        ssoLabel: oidcEnabled(db) ? loadOidcSettings(db).buttonLabel || 'SSO' : null,
        ssoOnly: oidcEnabled(db) && loadOidcSettings(db).ssoOnly,
        ...loadSharingSettings(db),
      },
      200,
    );
  });

  router.openapi(registerRoute, async (c) => {
    const { db } = c.var.deps;
    enforceLimit(c, registerLimiter, clientIp(c));

    const body = c.req.valid('json');
    if (body.invite !== undefined && !findLink(db, 'invite', body.invite)) {
      throw new AppError('LINK_INVALID', 'The invite link is invalid or expired');
    }
    if (body.invite === undefined && !isRegistrationOpen(db)) {
      throw new AppError('REGISTRATION_CLOSED');
    }

    const passwordHash = await hashPassword(body.password);
    const locale = body.locale ?? resolveLocale(c.req.header('accept-language'));

    let user;
    try {
      // better-sqlite3 transactions are synchronous, so the check-and-insert is atomic:
      // two concurrent first registrations cannot both become admin.
      user = db.transaction((tx) => {
        const first = tx.select({ id: users.id }).from(users).limit(1).get() === undefined;
        const invite = body.invite === undefined ? undefined : findLink(tx, 'invite', body.invite);
        if (body.invite !== undefined && !invite) {
          throw new AppError('LINK_INVALID', 'The invite link is invalid or expired');
        }
        if (!first && !invite && !isRegistrationOpen(tx)) throw new AppError('REGISTRATION_CLOSED');
        // With "only single sign-on", new accounts come through the provider (invite + SSO).
        if (!first && passwordsRestricted(tx, invite?.role ?? 'user')) {
          throw new AppError('SSO_REQUIRED');
        }
        const created = tx
          .insert(users)
          .values({
            email: body.email,
            passwordHash,
            locale,
            role: first ? 'admin' : (invite?.role ?? 'user'),
          })
          .returning()
          .get();
        // Single use: a second registration with the same link loses this race.
        if (invite && !useLink(tx, invite.id, created.id)) {
          throw new AppError('LINK_INVALID', 'The invite link was used already');
        }
        return created;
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
    // "Only single sign-on": administrators keep their password as emergency access.
    if (passwordsRestricted(db, user.role)) throw new AppError('SSO_REQUIRED');

    loginLimiter.reset(limitKey);
    if (isTwoFactorEnabled(user)) {
      return c.json(
        { twoFactorRequired: true as const, challenge: challenges.create(user.id) },
        202,
      );
    }
    const session = createSession(db, user.id, c.req.header('user-agent'));
    writeSessionCookie(c, session.token, session.expiresAt);
    return c.json({ user: toApiUser(user) }, 200);
  });

  router.openapi(loginTwoFactorRoute, (c) => {
    const { db } = c.var.deps;
    const { challenge, code } = c.req.valid('json');
    const userId = challenges.attempt(challenge);
    const limitKey = `${clientIp(c)}|${userId}`;
    enforceLimit(c, twoFactorLimiter, limitKey);
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) throw new AppError('TWO_FACTOR_EXPIRED');
    if (!verifySecondFactor(db, user, code)) throw new AppError('INVALID_TWO_FACTOR_CODE');
    challenges.finish(challenge);
    twoFactorLimiter.reset(limitKey);
    const session = createSession(db, user.id, c.req.header('user-agent'));
    writeSessionCookie(c, session.token, session.expiresAt);
    return c.json({ user: toApiUser(user) }, 200);
  });

  router.openapi(inviteCheckRoute, (c) => {
    enforceLimit(c, registerLimiter, clientIp(c));
    return c.json(
      { valid: findLink(c.var.deps.db, 'invite', c.req.valid('param').token) !== undefined },
      200,
    );
  });

  router.openapi(resetCheckRoute, (c) => {
    enforceLimit(c, registerLimiter, clientIp(c));
    const email = resetEmail(c.var.deps.db, c.req.valid('param').token);
    return c.json({ valid: email !== null, email }, 200);
  });

  router.openapi(resetPasswordRoute, async (c) => {
    enforceLimit(c, registerLimiter, clientIp(c));
    const { token, password } = c.req.valid('json');
    if (!resetEmail(c.var.deps.db, token)) {
      throw new AppError('LINK_INVALID', 'The link is invalid or expired');
    }
    try {
      resetPassword(c.var.deps.db, token, await hashPassword(password));
    } catch (error) {
      if (error instanceof AppError && error.code === 'NOT_FOUND') {
        throw new AppError('LINK_INVALID', 'The link is invalid or expired');
      }
      throw error;
    }
    return c.body(null, 204);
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
