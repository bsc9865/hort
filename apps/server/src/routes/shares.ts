import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, eq, shares } from '@hort/db';
import {
  createShareRequestSchema,
  shareListQuerySchema,
  shareListResponseSchema,
  shareSchema,
  updateShareRequestSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { hashPassword } from '../auth/password.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import {
  expiryFromDays,
  getOwnShare,
  listShares,
  newShareToken,
  ownsTarget,
} from '../shares/service.js';
import { loadSharingSettings } from '../sharing/settings.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});

const listRoute = createRoute({
  method: 'get',
  path: '/shares',
  tags: ['Sharing'],
  summary: 'Your public links',
  description: 'Optionally only those of one collection or tab (`kind` and `targetId`).',
  security,
  request: { query: shareListQuerySchema },
  responses: {
    200: json(shareListResponseSchema, 'Newest first.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const createShareRoute = createRoute({
  method: 'post',
  path: '/shares',
  tags: ['Sharing'],
  summary: 'Create a public read-only link',
  description:
    'Shares a collection or cockpit tab at `/s/{token}`. Visitors see titles, addresses, descriptions and favicons; notes and tags only with `includeNotesAndTags`. Trashed links are never shown.',
  security,
  request: jsonBody(createShareRequestSchema),
  responses: {
    201: json(shareSchema, 'The new share.'),
    400: jsonError('Invalid request or not your collection/tab (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const updateShareRoute = createRoute({
  method: 'patch',
  path: '/shares/{id}',
  tags: ['Sharing'],
  summary: 'Change password, expiry or options of a public link',
  security,
  request: { params: idParam, ...jsonBody(updateShareRequestSchema) },
  responses: {
    200: json(shareSchema, 'The updated share.'),
    400: jsonError('Invalid request (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such share (NOT_FOUND).'),
  },
});

const deleteShareRoute = createRoute({
  method: 'delete',
  path: '/shares/{id}',
  tags: ['Sharing'],
  summary: 'Revoke a public link',
  security,
  request: { params: idParam },
  responses: {
    204: { description: 'Revoked; the link answers 404 from now on.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such share (NOT_FOUND).'),
  },
});

export function shareRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(listRoute, (c) => {
    const user = requireUser(c);
    return c.json({ items: listShares(c.var.deps.db, user.id, c.req.valid('query')) }, 200);
  });

  router.openapi(createShareRoute, async (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    if (!loadSharingSettings(db).publicLinks) {
      throw new AppError('SHARING_DISABLED', 'Public links are turned off on this instance');
    }
    const body = c.req.valid('json');
    if (!ownsTarget(db, user.id, body.kind, body.targetId)) {
      throw new AppError('VALIDATION_FAILED', 'Unknown collection or tab', [
        { path: ['targetId'], code: 'not_found' },
      ]);
    }
    const passwordHash = body.password ? await hashPassword(body.password) : null;
    const row = db
      .insert(shares)
      .values({
        userId: user.id,
        kind: body.kind,
        collectionId: body.kind === 'collection' ? body.targetId : null,
        tabId: body.kind === 'tab' ? body.targetId : null,
        token: newShareToken(),
        passwordHash,
        includeSubcollections: body.includeSubcollections,
        includeNotesAndTags: body.includeNotesAndTags,
        expiresAt: expiryFromDays(body.expiresInDays),
      })
      .returning({ id: shares.id })
      .get();
    const share = getOwnShare(db, user.id, row.id);
    if (!share) throw new AppError('INTERNAL', 'Share not readable after insert');
    return c.json(share, 201);
  });

  router.openapi(updateShareRoute, async (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    const body = c.req.valid('json');
    if (!getOwnShare(db, user.id, id)) throw new AppError('NOT_FOUND', 'Share not found');
    const changes = {
      ...(body.password !== undefined
        ? { passwordHash: body.password === null ? null : await hashPassword(body.password) }
        : {}),
      ...(body.expiresInDays !== undefined
        ? { expiresAt: expiryFromDays(body.expiresInDays) }
        : {}),
      ...(body.includeSubcollections !== undefined
        ? { includeSubcollections: body.includeSubcollections }
        : {}),
      ...(body.includeNotesAndTags !== undefined
        ? { includeNotesAndTags: body.includeNotesAndTags }
        : {}),
    };
    db.update(shares)
      .set(changes)
      .where(and(eq(shares.id, id), eq(shares.userId, user.id)))
      .run();
    const share = getOwnShare(db, user.id, id);
    if (!share) throw new AppError('NOT_FOUND', 'Share not found');
    return c.json(share, 200);
  });

  router.openapi(deleteShareRoute, (c) => {
    const user = requireUser(c);
    const removed = c.var.deps.db
      .delete(shares)
      .where(and(eq(shares.id, c.req.valid('param').id), eq(shares.userId, user.id)))
      .run().changes;
    if (removed === 0) throw new AppError('NOT_FOUND', 'Share not found');
    return c.body(null, 204);
  });

  return router;
}
