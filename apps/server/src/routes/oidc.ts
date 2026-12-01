import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { resolveLocale } from '@hort/i18n';
import { oidcSettingsSchema, oidcTestResultSchema, updateOidcSettingsSchema } from '@hort/shared';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../app.js';
import { writeSessionCookie } from '../auth/cookies.js';
import {
  authorizationUrl,
  completeLogin,
  loadOidcSettings,
  oidcEnabled,
  PendingLogins,
  safeRedirect,
  saveOidcSettings,
  SsoFailure,
  testProvider,
  toApiOidcSettings,
} from '../auth/oidc.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { clientIp, expectedOrigin, requestProtocol } from '../auth/request-info.js';
import { requireAdminSession } from '../auth/require-admin.js';
import { createSession } from '../auth/sessions.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const STATE_COOKIE = 'hort_oidc';
const COOKIE_PATH = '/api/auth/oidc';
const adminErrors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Only administrators, only with a browser session (FORBIDDEN).'),
};
const redirect = {
  description:
    'Redirect (to the identity provider, back into Hort, or to the sign-in page with `?sso=<reason>`).',
};

const loginRoute = createRoute({
  method: 'get',
  path: '/auth/oidc/login',
  tags: ['Authentication'],
  summary: 'Sign in with single sign-on',
  description:
    'Starts the OpenID Connect sign-in (ADR 0080): redirects to the identity provider. `redirect` is the Hort page to return to; `invite` an invite token, which lets a new account be created for the signed-in address.',
  request: {
    query: z.object({
      redirect: z.string().max(2000).optional(),
      invite: z.string().max(200).optional(),
    }),
  },
  responses: { 302: redirect },
});

const callbackRoute = createRoute({
  method: 'get',
  path: '/auth/oidc/callback',
  tags: ['Authentication'],
  summary: 'Return from the identity provider',
  description:
    'Where the identity provider sends the browser back (register this address there). Signs in the account linked to the identity, or the account with the verified e-mail address.',
  responses: { 302: redirect },
});

const getRoute = createRoute({
  method: 'get',
  path: '/admin/oidc',
  tags: ['Administration'],
  summary: 'Single sign-on (OpenID Connect) settings',
  description:
    'The client secret is never returned, only whether it is set. `redirectUri` is the address to register at the identity provider.',
  security,
  responses: { 200: json(oidcSettingsSchema, 'The settings.'), ...adminErrors },
});

const putRoute = createRoute({
  method: 'put',
  path: '/admin/oidc',
  tags: ['Administration'],
  summary: 'Change the single sign-on settings',
  description:
    'Omitted `clientSecret` keeps the stored one, an empty string removes it (public client with PKCE). `ssoOnly` turns password sign-in off for everyone but administrators.',
  security,
  request: jsonBody(updateOidcSettingsSchema),
  responses: {
    200: json(oidcSettingsSchema, 'The new settings.'),
    400: jsonError('Invalid input, or issuer/client ID missing to switch on (VALIDATION_FAILED).'),
    ...adminErrors,
  },
});

const testRoute = createRoute({
  method: 'post',
  path: '/admin/oidc/test',
  tags: ['Administration'],
  summary: 'Test the identity provider',
  description: 'Fetches the provider metadata with the saved settings (also when switched off).',
  security,
  responses: { 200: json(oidcTestResultSchema, 'Whether it worked, and why not.'), ...adminErrors },
});

export function oidcRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  const pending = new PendingLogins();
  const startLimiter = new RateLimiter(30, 15 * 60 * 1000);

  const failed = (c: Parameters<Parameters<typeof router.openapi>[1]>[0], reason: string) =>
    c.redirect(`/login?sso=${reason}`, 302);

  router.openapi(loginRoute, async (c) => {
    const { db, logger } = c.var.deps;
    if (!oidcEnabled(db)) return failed(c, 'disabled');
    enforceLimit(c, startLimiter, clientIp(c));
    const query = c.req.valid('query');
    try {
      const { url, state } = await authorizationUrl(
        loadOidcSettings(db),
        pending,
        expectedOrigin(c),
        {
          redirect: safeRedirect(query.redirect),
          invite: query.invite ?? null,
        },
      );
      setCookie(c, STATE_COOKIE, state, {
        httpOnly: true,
        // The provider sends the browser back with a top-level GET: Lax cookies come along.
        sameSite: 'Lax',
        path: COOKIE_PATH,
        secure: requestProtocol(c) === 'https:',
        maxAge: 600,
      });
      return c.redirect(url.href, 302);
    } catch (error) {
      logger.error('Single sign-on could not start', {
        error: error instanceof Error ? error.message : String(error),
      });
      return failed(c, 'failed');
    }
  });

  router.openapi(callbackRoute, async (c) => {
    const { db, logger } = c.var.deps;
    if (!oidcEnabled(db)) return failed(c, 'disabled');
    const cookieState = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: COOKIE_PATH });
    const state = c.req.query('state');
    // The state must come back in the browser that started the sign-in (no login CSRF).
    const item = state && cookieState === state ? pending.take(state) : null;
    if (!state || !item) return failed(c, 'failed');
    const currentUrl = new URL(`${expectedOrigin(c)}/api/auth/oidc/callback`);
    currentUrl.search = new URL(c.req.url).search;
    try {
      const user = await completeLogin(
        db,
        loadOidcSettings(db),
        { ...item, state },
        currentUrl,
        resolveLocale(c.req.header('accept-language')),
      );
      const session = createSession(db, user.id, c.req.header('user-agent'));
      writeSessionCookie(c, session.token, session.expiresAt);
      return c.redirect(item.redirect, 302);
    } catch (error) {
      const reason = error instanceof SsoFailure ? error.reason : 'failed';
      // Refused people (no account, unverified address) are expected; failures are not.
      const details = { reason, error: error instanceof Error ? error.message : String(error) };
      if (reason === 'failed') logger.error('Single sign-on failed', details);
      else logger.info('Single sign-on refused', details);
      return failed(c, reason);
    }
  });

  router.openapi(getRoute, (c) => {
    requireAdminSession(c);
    return c.json(toApiOidcSettings(loadOidcSettings(c.var.deps.db), expectedOrigin(c)), 200);
  });

  router.openapi(putRoute, (c) => {
    requireAdminSession(c);
    const saved = saveOidcSettings(c.var.deps.db, c.req.valid('json'));
    return c.json(toApiOidcSettings(saved, expectedOrigin(c)), 200);
  });

  router.openapi(testRoute, async (c) => {
    requireAdminSession(c);
    return c.json(await testProvider(loadOidcSettings(c.var.deps.db)), 200);
  });

  return router;
}
