import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  publicShareSchema,
  unlockShareRequestSchema,
  unlockShareResponseSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { verifyPassword } from '../auth/password.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { clientIp } from '../auth/request-info.js';
import { AppError } from '../errors.js';
import {
  buildPublicShare,
  createAccessGrant,
  findActiveShare,
  recordView,
  shareShowsAsset,
  verifyAccessGrant,
} from '../shares/service.js';
import { sendAsset } from './assets.js';
import { loadSharingSettings } from '../sharing/settings.js';
import { json, jsonBody, jsonError } from './openapi.js';

const MINUTE = 60 * 1000;

const tokenParam = z
  .string()
  .regex(/^[\w-]{20,64}$/)
  .openapi({ param: { name: 'token', in: 'path' } });
const accessQuery = z.object({
  access: z
    .string()
    .max(200)
    .optional()
    .openapi({ description: 'Grant from `/unlock` (password-protected links only).' }),
});
const notFound = jsonError('Unknown, expired or revoked link (NOT_FOUND).');

const viewRoute = createRoute({
  method: 'get',
  path: '/public/shares/{token}',
  tags: ['Sharing'],
  summary: 'Open a public link (no sign-in)',
  request: { params: z.object({ token: tokenParam }), query: accessQuery },
  responses: {
    200: json(publicShareSchema, 'What the link shows.'),
    401: jsonError('Password protected and not unlocked (PASSWORD_REQUIRED).'),
    404: notFound,
    429: jsonError('Too many requests (RATE_LIMITED).'),
  },
});

const unlockRoute = createRoute({
  method: 'post',
  path: '/public/shares/{token}/unlock',
  tags: ['Sharing'],
  summary: 'Unlock a password-protected public link',
  request: { params: z.object({ token: tokenParam }), ...jsonBody(unlockShareRequestSchema) },
  responses: {
    200: json(unlockShareResponseSchema, 'A grant valid for 12 hours.'),
    401: jsonError('Wrong password (INVALID_CREDENTIALS).'),
    404: notFound,
    429: jsonError('Too many attempts (RATE_LIMITED).'),
  },
});

const assetRoute = createRoute({
  method: 'get',
  path: '/public/shares/{token}/assets/{id}',
  tags: ['Sharing'],
  summary: 'Favicon of a link in a public share',
  request: {
    params: z.object({
      token: tokenParam,
      id: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .openapi({ param: { name: 'id', in: 'path' } }),
    }),
    query: accessQuery,
  },
  responses: {
    200: {
      description: 'The image.',
      content: { 'image/*': { schema: z.string().openapi({ format: 'binary' }) } },
    },
    404: jsonError('Not part of this share (NOT_FOUND).'),
  },
});

export function publicShareRoutes() {
  const viewLimiter = new RateLimiter(120, MINUTE);
  const unlockLimiter = new RateLimiter(10, 15 * MINUTE);
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(viewRoute, (c) => {
    enforceLimit(c, viewLimiter, clientIp(c));
    const { db } = c.var.deps;
    const { token } = c.req.valid('param');
    const { access } = c.req.valid('query');
    // Switched off by the administrator (ADR 0082): as if the link did not exist.
    const share = loadSharingSettings(db).publicLinks ? findActiveShare(db, token) : undefined;
    if (!share) throw new AppError('NOT_FOUND', 'Link not found');
    if (!verifyAccessGrant(db, share, access)) {
      throw new AppError('PASSWORD_REQUIRED', 'This link is password protected');
    }
    const suffix = access ? `?access=${encodeURIComponent(access)}` : '';
    const content = buildPublicShare(
      db,
      share,
      (assetId) => `/api/public/shares/${token}/assets/${assetId}${suffix}`,
    );
    if (!content) throw new AppError('NOT_FOUND', 'Link not found');
    recordView(db, share.id);
    c.header('Cache-Control', 'no-store');
    return c.json(content, 200);
  });

  router.openapi(unlockRoute, async (c) => {
    const { db } = c.var.deps;
    const { token } = c.req.valid('param');
    enforceLimit(c, unlockLimiter, `${clientIp(c)}:${token}`);
    // Switched off by the administrator (ADR 0082): as if the link did not exist.
    const share = loadSharingSettings(db).publicLinks ? findActiveShare(db, token) : undefined;
    if (!share) throw new AppError('NOT_FOUND', 'Link not found');
    if (
      share.passwordHash !== null &&
      !(await verifyPassword(share.passwordHash, c.req.valid('json').password))
    ) {
      throw new AppError('INVALID_CREDENTIALS', 'Wrong password');
    }
    const grant = createAccessGrant(db, share);
    return c.json({ access: grant.access, expiresAt: grant.expiresAt.toISOString() }, 200);
  });

  router.openapi(assetRoute, (c) => {
    enforceLimit(c, viewLimiter, clientIp(c));
    const { db } = c.var.deps;
    const { token, id } = c.req.valid('param');
    // Switched off by the administrator (ADR 0082): as if the link did not exist.
    const share = loadSharingSettings(db).publicLinks ? findActiveShare(db, token) : undefined;
    if (
      !share ||
      !verifyAccessGrant(db, share, c.req.valid('query').access) ||
      !shareShowsAsset(db, share, id)
    ) {
      throw new AppError('NOT_FOUND', 'Not part of this share');
    }
    return sendAsset(c, id);
  });

  return router;
}
