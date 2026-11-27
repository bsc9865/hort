import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  recoveryCodesSchema,
  twoFactorConfirmRequestSchema,
  twoFactorEnableRequestSchema,
  twoFactorSetupRequestSchema,
  twoFactorSetupSchema,
  twoFactorStatusSchema,
} from '@hort/shared';
import type { Context } from 'hono';
import type { AppEnv } from '../app.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { requireUser } from '../auth/require-user.js';
import {
  beginTwoFactorSetup,
  disableTwoFactor,
  enableTwoFactor,
  regenerateRecoveryCodes,
  twoFactorStatus,
} from '../auth/two-factor.js';
import { AppError } from '../errors.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const errors = {
  401: jsonError(
    'Not signed in (UNAUTHORIZED), wrong password (INVALID_CREDENTIALS) or code (INVALID_TWO_FACTOR_CODE).',
  ),
  403: jsonError('Only with a browser session, not with an API token (FORBIDDEN).'),
  429: jsonError('Too many attempts (RATE_LIMITED).'),
};

const statusRoute = createRoute({
  method: 'get',
  path: '/auth/2fa',
  tags: ['Auth'],
  summary: 'Two-factor sign-in state',
  security,
  responses: { 200: json(twoFactorStatusSchema, 'Whether 2FA is on.'), ...errors },
});

const setupRoute = createRoute({
  method: 'post',
  path: '/auth/2fa/setup',
  tags: ['Auth'],
  summary: 'Start turning on two-factor sign-in',
  description:
    'Creates a new secret for an authenticator app (TOTP, 6 digits, 30 s). It becomes active with the first code sent to `POST /auth/2fa/enable`.',
  security,
  request: jsonBody(twoFactorSetupRequestSchema),
  responses: {
    200: json(twoFactorSetupSchema, 'Secret, otpauth URI and QR code.'),
    409: jsonError('2FA is already on (CONFLICT).'),
    ...errors,
  },
});

const enableRoute = createRoute({
  method: 'post',
  path: '/auth/2fa/enable',
  tags: ['Auth'],
  summary: 'Turn on two-factor sign-in',
  description:
    'Confirms the setup with a code from the app. Returns ten recovery codes – shown only now – and signs out all other sessions.',
  security,
  request: jsonBody(twoFactorEnableRequestSchema),
  responses: {
    200: json(recoveryCodesSchema, 'The recovery codes.'),
    409: jsonError('2FA is already on or the setup was not started (CONFLICT).'),
    ...errors,
  },
});

const disableRoute = createRoute({
  method: 'post',
  path: '/auth/2fa/disable',
  tags: ['Auth'],
  summary: 'Turn off two-factor sign-in',
  security,
  request: jsonBody(twoFactorConfirmRequestSchema),
  responses: {
    204: { description: 'Two-factor sign-in is off.' },
    409: jsonError('2FA is off (CONFLICT).'),
    ...errors,
  },
});

const recoveryRoute = createRoute({
  method: 'post',
  path: '/auth/2fa/recovery-codes',
  tags: ['Auth'],
  summary: 'Replace the recovery codes',
  description: 'The old codes stop working.',
  security,
  request: jsonBody(twoFactorConfirmRequestSchema),
  responses: {
    200: json(recoveryCodesSchema, 'The new recovery codes.'),
    409: jsonError('2FA is off (CONFLICT).'),
    ...errors,
  },
});

/** 2FA settings change how one signs in: only a browser session may do that, no API token. */
function requireSessionUser(c: Context<AppEnv>) {
  const user = requireUser(c);
  if (!c.var.session) throw new AppError('FORBIDDEN', 'Needs a browser session');
  return user;
}

export function twoFactorRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  // Password and codes are checked here: limit guessing per user.
  const limiter = new RateLimiter(10, FIFTEEN_MINUTES);

  router.openapi(statusRoute, (c) =>
    c.json(twoFactorStatus(c.var.deps.db, requireSessionUser(c)), 200),
  );
  router.openapi(setupRoute, async (c) => {
    const user = requireSessionUser(c);
    enforceLimit(c, limiter, user.id);
    return c.json(
      await beginTwoFactorSetup(c.var.deps.db, user, c.req.valid('json').password),
      200,
    );
  });
  router.openapi(enableRoute, (c) => {
    const user = requireSessionUser(c);
    enforceLimit(c, limiter, user.id);
    const recoveryCodes = enableTwoFactor(
      c.var.deps.db,
      user,
      c.req.valid('json').code,
      c.var.session?.id ?? null,
    );
    return c.json({ recoveryCodes }, 200);
  });
  router.openapi(disableRoute, async (c) => {
    const user = requireSessionUser(c);
    enforceLimit(c, limiter, user.id);
    const { password, code } = c.req.valid('json');
    await disableTwoFactor(c.var.deps.db, user, password, code);
    return c.body(null, 204);
  });
  router.openapi(recoveryRoute, async (c) => {
    const user = requireSessionUser(c);
    enforceLimit(c, limiter, user.id);
    const { password, code } = c.req.valid('json');
    const recoveryCodes = await regenerateRecoveryCodes(c.var.deps.db, user, password, code);
    return c.json({ recoveryCodes }, 200);
  });
  return router;
}
