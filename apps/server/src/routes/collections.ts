import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { asc, bookmarkCollections, bookmarks, collections, eq, ne, and, sql } from '@hort/db';
import { collectionListResponseSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { json, jsonError } from './openapi.js';

const listCollections = createRoute({
  method: 'get',
  path: '/collections',
  tags: ['Collections'],
  summary: 'All collections of the user (flat, with parent ids)',
  security: [{ session: [] }],
  responses: {
    200: json(collectionListResponseSchema, 'Collections in display order.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function collectionRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(listCollections, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const counts = db
      .select({ collectionId: bookmarkCollections.collectionId, count: sql<number>`count(*)` })
      .from(bookmarkCollections)
      .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
      .where(and(eq(bookmarks.userId, user.id), ne(bookmarks.status, 'trashed')))
      .groupBy(bookmarkCollections.collectionId)
      .all();
    const countById = new Map(counts.map((row) => [row.collectionId, row.count]));
    const items = db
      .select({ id: collections.id, parentId: collections.parentId, name: collections.name })
      .from(collections)
      .where(eq(collections.userId, user.id))
      .orderBy(asc(collections.sortOrder), asc(collections.name))
      .all()
      .map((row) => ({ ...row, bookmarkCount: countById.get(row.id) ?? 0 }));
    return c.json({ items }, 200);
  });
  return router;
}
