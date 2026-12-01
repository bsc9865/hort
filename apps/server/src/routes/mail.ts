import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { eq, users } from '@hort/db';
import {
  forgotPasswordRequestSchema,
  inboxAddressSchema,
  inboxSettingsSchema,
  updateInboxSettingsSchema,
  mailSettingsSchema,
  mailTestResultSchema,
  updateMailSettingsSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { createResetLink } from '../admin/users.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { clientIp, expectedOrigin } from '../auth/request-info.js';
import { requireAdminSession } from '../auth/require-admin.js';
import { requireUser } from '../auth/require-user.js';
import {
  enqueueInbox,
  inboxAddress,
  loadInboxSettings,
  saveInboxSettings,
  toApiInboxSettings,
} from '../mail/inbox.js';
import { MailError } from '../mail/mailer.js';
import { passwordsRestricted } from '../auth/oidc.js';
import { resetMail, testMail } from '../mail/messages.js';
import {
  loadMailSettings,
  mailEnabled,
  saveMailSettings,
  toApiMailSettings,
} from '../mail/settings.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const MINUTE = 60 * 1000;
const adminErrors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Only administrators, only with a browser session (FORBIDDEN).'),
};

const getRoute = createRoute({
  method: 'get',
  path: '/admin/mail',
  tags: ['Administration'],
  summary: 'E-mail (SMTP) settings',
  description: 'The password is never returned, only whether it is set (ADR 0065).',
  security,
  responses: { 200: json(mailSettingsSchema, 'The settings.'), ...adminErrors },
});

const putRoute = createRoute({
  method: 'put',
  path: '/admin/mail',
  tags: ['Administration'],
  summary: 'Change the e-mail settings',
  description:
    'Omitted `password` keeps the stored one, an empty string removes it. Hort sends password reset mails and the digests people choose; set PUBLIC_URL so links in mails work.',
  security,
  request: jsonBody(updateMailSettingsSchema),
  responses: {
    200: json(mailSettingsSchema, 'The new settings.'),
    400: jsonError('Invalid input, or server/sender missing to switch on (VALIDATION_FAILED).'),
    ...adminErrors,
  },
});

const testRoute = createRoute({
  method: 'post',
  path: '/admin/mail/test',
  tags: ['Administration'],
  summary: 'Send a test mail',
  description: 'Sends a mail with the saved settings to your own address (also when switched off).',
  security,
  responses: { 200: json(mailTestResultSchema, 'Whether it worked, and why not.'), ...adminErrors },
});

const forgotRoute = createRoute({
  method: 'post',
  path: '/auth/forgot-password',
  tags: ['Account'],
  summary: 'Get a password reset link by e-mail',
  description:
    'When e-mail is set up and an account has this address, a reset link (24 hours, once) is mailed to it. The answer is the same either way, so it does not reveal which addresses have accounts. Rate-limited.',
  request: jsonBody(forgotPasswordRequestSchema),
  responses: {
    202: { description: 'If the address has an account, a mail is on its way.' },
    400: jsonError('Invalid address (VALIDATION_FAILED).'),
    429: jsonError('Too many requests (RATE_LIMITED).'),
  },
});

const getInboxRoute = createRoute({
  method: 'get',
  path: '/admin/mail/inbox',
  tags: ['Administration'],
  summary: 'Saving by e-mail: the IMAP mailbox',
  description: 'The password is never returned (ADR 0066).',
  security,
  responses: { 200: json(inboxSettingsSchema, 'The settings.'), ...adminErrors },
});

const putInboxRoute = createRoute({
  method: 'put',
  path: '/admin/mail/inbox',
  tags: ['Administration'],
  summary: 'Change the mailbox for saving by e-mail',
  description:
    'Hort checks the mailbox every five minutes for unseen mails to `local+token@domain` variants of `address`, saves their links for the person with that token and marks them seen. The mail server must deliver plus addresses to this mailbox.',
  security,
  request: jsonBody(updateInboxSettingsSchema),
  responses: {
    200: json(inboxSettingsSchema, 'The new settings.'),
    400: jsonError('Invalid input, or server/address missing to switch on (VALIDATION_FAILED).'),
    ...adminErrors,
  },
});

const myAddressRoute = createRoute({
  method: 'get',
  path: '/settings/inbox',
  tags: ['Account'],
  summary: 'Your address for saving by e-mail',
  description:
    'Mail links to this address to save them (source `email`). Null while the admin has not set it up.',
  security,
  responses: {
    200: json(inboxAddressSchema, 'Your address.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const rotateRoute = createRoute({
  method: 'post',
  path: '/settings/inbox/rotate',
  tags: ['Account'],
  summary: 'Get a new address for saving by e-mail',
  description: 'The old address stops working (e.g. when it got spam).',
  security,
  responses: {
    200: json(inboxAddressSchema, 'Your new address.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function mailRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  const forgotByIp = new RateLimiter(10, 15 * MINUTE);
  const forgotByEmail = new RateLimiter(3, 60 * MINUTE);

  router.openapi(getRoute, (c) => {
    requireAdminSession(c);
    return c.json(toApiMailSettings(loadMailSettings(c.var.deps.db)), 200);
  });

  router.openapi(putRoute, (c) => {
    requireAdminSession(c);
    return c.json(toApiMailSettings(saveMailSettings(c.var.deps.db, c.req.valid('json'))), 200);
  });

  router.openapi(testRoute, async (c) => {
    const admin = requireAdminSession(c);
    const { db, services } = c.var.deps;
    const settings = loadMailSettings(db);
    try {
      if (settings.host === '' || settings.from === '')
        throw new MailError('No server or sender set');
      await services.mail.send(settings, testMail(admin.email, admin.locale));
      return c.json({ ok: true, error: null, to: admin.email }, 200);
    } catch (error) {
      if (!(error instanceof MailError)) throw error;
      return c.json({ ok: false, error: error.message, to: admin.email }, 200);
    }
  });

  router.openapi(forgotRoute, async (c) => {
    enforceLimit(c, forgotByIp, clientIp(c));
    const { db, services, logger } = c.var.deps;
    const email = c.req.valid('json').email.trim().toLowerCase();
    enforceLimit(c, forgotByEmail, email);
    if (!mailEnabled(db)) return c.body(null, 202);
    const user = db.select().from(users).where(eq(users.email, email)).get();
    // Accounts that sign in only with single sign-on get no reset mail (same answer).
    if (user && !passwordsRestricted(db, user.role)) {
      const link = createResetLink(db, user.id, user.id);
      const origin = c.var.deps.config.publicOrigin ?? expectedOrigin(c);
      try {
        await services.mail.send(
          loadMailSettings(db),
          resetMail(user.email, `${origin}${link.path}`, user.locale),
        );
      } catch (error) {
        // Same answer as for unknown addresses; the admin sees the failure in the log.
        if (!(error instanceof MailError)) throw error;
        logger.error('Reset mail failed', { error: error.message });
      }
    }
    return c.body(null, 202);
  });

  router.openapi(getInboxRoute, (c) => {
    requireAdminSession(c);
    return c.json(toApiInboxSettings(loadInboxSettings(c.var.deps.db)), 200);
  });

  router.openapi(putInboxRoute, (c) => {
    requireAdminSession(c);
    const { db, services } = c.var.deps;
    const saved = saveInboxSettings(db, c.req.valid('json'));
    if (enqueueInbox(db)) services.worker.notify();
    return c.json(toApiInboxSettings(saved), 200);
  });

  router.openapi(myAddressRoute, (c) => {
    const user = requireUser(c);
    return c.json({ address: inboxAddress(c.var.deps.db, user.id) }, 200);
  });

  router.openapi(rotateRoute, (c) => {
    const user = requireUser(c);
    return c.json({ address: inboxAddress(c.var.deps.db, user.id, true) }, 200);
  });

  return router;
}
