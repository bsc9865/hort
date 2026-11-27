import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { emptyTrashResponseSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { emitBookmarkEvent, snapshotForDelete, snapshotTrash } from '../webhooks/service.js';
import { deleteTrashedBookmark, emptyTrash } from '../trash/service.js';
import { json, jsonError, security } from './openapi.js';

const emptyTrashRoute = createRoute({
  method: 'delete',
  path: '/trash',
  tags: ['Bookmarks'],
  summary: 'Empty the trash',
  description:
    'Deletes every bookmark in the trash for good, with its tags, collection links and cockpit placements. List the trash with `GET /bookmarks?view=trash`; restore with `PATCH /bookmarks/{id}` (`status`).',
  security,
  responses: {
    200: json(emptyTrashResponseSchema, 'Number of deleted bookmarks.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const deleteTrashedRoute = createRoute({
  method: 'delete',
  path: '/trash/{id}',
  tags: ['Bookmarks'],
  summary: 'Delete a trashed bookmark for good',
  security,
  request: {
    params: z.object({
      id: z
        .string()
        .min(1)
        .openapi({ param: { name: 'id', in: 'path' } }),
    }),
  },
  responses: {
    204: { description: 'Deleted.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark in the trash (NOT_FOUND).'),
  },
});

export function trashRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(emptyTrashRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const gone = snapshotTrash(db, user.id);
    const deleted = emptyTrash(db, user.id);
    if (emitBookmarkEvent(db, user.id, 'bookmark.deleted', gone) > 0) services.worker.notify();
    return c.json({ deleted }, 200);
  });
  router.openapi(deleteTrashedRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const id = c.req.valid('param').id;
    const gone = snapshotForDelete(db, user.id, [id]);
    if (!deleteTrashedBookmark(db, user.id, id)) {
      throw new AppError('NOT_FOUND', 'Bookmark not found in the trash');
    }
    if (emitBookmarkEvent(db, user.id, 'bookmark.deleted', gone) > 0) services.worker.notify();
    return c.body(null, 204);
  });
  return router;
}
