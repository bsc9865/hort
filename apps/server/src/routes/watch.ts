import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, bookmarks, eq, type Db } from '@hort/db';
import { pageChangesSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { checkWatch, markChangesSeen, pageChanges } from '../watch/service.js';
import { json, jsonError, security } from './openapi.js';

const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});

const changesRoute = createRoute({
  method: 'get',
  path: '/bookmarks/{id}/changes',
  tags: ['Archive'],
  summary: 'What changed on a watched page',
  description:
    'Watch state and a paragraph diff of the last change (ADR 0055). Start watching with `watchChanges: true` on the bookmark; pages are fetched weekly.',
  security,
  request: { params: idParam },
  responses: {
    200: json(pageChangesSchema, 'State and diff; `watch` is null when not watched.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const checkRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/changes/check',
  tags: ['Archive'],
  summary: 'Check a watched page now',
  description: 'Fetches the page (SSRF-protected, up to 20 seconds) and compares its main text.',
  security,
  request: { params: idParam },
  responses: {
    200: json(pageChangesSchema, 'State and diff after the check.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
    409: jsonError('The page is not watched (CONFLICT).'),
  },
});

const seenRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/changes/seen',
  tags: ['Archive'],
  summary: 'Mark the last change as seen',
  security,
  request: { params: idParam },
  responses: {
    204: { description: 'Marked as seen.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

function ownBookmark(db: Db, userId: string, id: string): string {
  const row = db
    .select({ id: bookmarks.id })
    .from(bookmarks)
    .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, userId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
  return row.id;
}

export function watchRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(changesRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const id = ownBookmark(db, user.id, c.req.valid('param').id);
    return c.json(pageChanges(db, user.id, id), 200);
  });

  router.openapi(checkRoute, async (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const id = ownBookmark(db, user.id, c.req.valid('param').id);
    if (pageChanges(db, user.id, id).watch === null) {
      throw new AppError('CONFLICT', 'This page is not watched');
    }
    await checkWatch(db, id, services.watch.fetchPage);
    services.worker.notify();
    return c.json(pageChanges(db, user.id, id), 200);
  });

  router.openapi(seenRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const id = ownBookmark(db, user.id, c.req.valid('param').id);
    markChangesSeen(db, user.id, id);
    return c.body(null, 204);
  });

  return router;
}
