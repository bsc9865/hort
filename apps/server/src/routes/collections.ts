import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, bookmarkCollections, bookmarks, collections, eq, ne, sql } from '@hort/db';
import {
  collectionListResponseSchema,
  collectionSummarySchema,
  createCollectionRequestSchema,
  dashboardColorSchema,
  deleteCollectionResponseSchema,
  updateCollectionRequestSchema,
  type CollectionSummary,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { AppError } from '../errors.js';
import { memberCounts } from '../collections/sharing.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const tags = ['Collections'];
const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});

const listCollections = createRoute({
  method: 'get',
  path: '/collections',
  tags,
  summary: 'All collections of the user (flat, depth-first, with paths)',
  security,
  responses: {
    200: json(collectionListResponseSchema, 'Collections in display order.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const createCollection = createRoute({
  method: 'post',
  path: '/collections',
  tags,
  summary: 'Create a collection',
  description: 'New collections go to the end of their parent.',
  security,
  request: jsonBody(createCollectionRequestSchema),
  responses: {
    201: json(collectionSummarySchema, 'The new collection.'),
    400: jsonError('Invalid input or unknown parent (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const updateCollection = createRoute({
  method: 'patch',
  path: '/collections/{id}',
  tags,
  summary: 'Rename, recolor or move a collection',
  description:
    '`parentId` moves the collection with everything below it; it cannot be moved into itself or one of its sub-collections.',
  security,
  request: { params: idParam, ...jsonBody(updateCollectionRequestSchema) },
  responses: {
    200: json(collectionSummarySchema, 'The updated collection.'),
    400: jsonError('Invalid input, unknown parent or a cycle (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such collection (NOT_FOUND).'),
  },
});

const deleteCollection = createRoute({
  method: 'delete',
  path: '/collections/{id}',
  tags,
  summary: 'Delete a collection and its sub-collections',
  description:
    'Bookmarks are never deleted; they only leave the deleted collections (and stay in their other collections).',
  security,
  request: { params: idParam },
  responses: {
    200: json(deleteCollectionResponseSchema, 'How many collections were deleted.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such collection (NOT_FOUND).'),
  },
});

const colorOf = (value: string | null) => {
  const parsed = dashboardColorSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** The listing with paths and direct bookmark counts (trash excluded). */
function listing(db: Parameters<typeof loadCollectionTree>[0], userId: string) {
  const counts = db
    .select({ collectionId: bookmarkCollections.collectionId, count: sql<number>`count(*)` })
    .from(bookmarkCollections)
    .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
    .where(and(eq(bookmarks.userId, userId), ne(bookmarks.status, 'trashed')))
    .groupBy(bookmarkCollections.collectionId)
    .all();
  const countById = new Map(counts.map((row) => [row.collectionId, row.count]));
  const members = memberCounts(db, userId);
  return loadCollectionTree(db, userId)
    .ordered()
    .map((node): CollectionSummary => ({
      id: node.id,
      parentId: node.parentId,
      name: node.name,
      path: node.path,
      color: colorOf(node.color),
      bookmarkCount: countById.get(node.id) ?? 0,
      memberCount: members.get(node.id) ?? 0,
    }));
}

function summaryOf(db: Parameters<typeof loadCollectionTree>[0], userId: string, id: string) {
  const summary = listing(db, userId).find((item) => item.id === id);
  if (!summary) throw new AppError('NOT_FOUND', 'Collection not found');
  return summary;
}

export function collectionRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(listCollections, (c) => {
    const user = requireUser(c);
    return c.json({ items: listing(c.var.deps.db, user.id) }, 200);
  });

  router.openapi(createCollection, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const body = c.req.valid('json');
    const parentId = body.parentId ?? null;
    const id = db.transaction((tx) => {
      const tree = loadCollectionTree(tx, user.id);
      if (parentId !== null && !tree.byId.has(parentId)) {
        throw new AppError('VALIDATION_FAILED', 'Unknown parent collection');
      }
      const siblings = tree.children.get(parentId) ?? [];
      const sortOrder = siblings.reduce((max, s) => Math.max(max, s.sortOrder), -1) + 1;
      return tx
        .insert(collections)
        .values({
          userId: user.id,
          parentId,
          name: body.name,
          color: body.color ?? null,
          sortOrder,
        })
        .returning({ id: collections.id })
        .get().id;
    });
    return c.json(summaryOf(db, user.id, id), 201);
  });

  router.openapi(updateCollection, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    const changes = c.req.valid('json');
    db.transaction((tx) => {
      const tree = loadCollectionTree(tx, user.id);
      const node = tree.byId.get(id);
      if (!node) throw new AppError('NOT_FOUND', 'Collection not found');
      let sortOrder: number | undefined;
      if (changes.parentId !== undefined && changes.parentId !== node.parentId) {
        if (changes.parentId !== null) {
          if (!tree.byId.has(changes.parentId)) {
            throw new AppError('VALIDATION_FAILED', 'Unknown parent collection');
          }
          if (tree.descendants(id).includes(changes.parentId)) {
            throw new AppError(
              'VALIDATION_FAILED',
              'A collection cannot be moved into itself or one of its sub-collections',
            );
          }
        }
        const siblings = tree.children.get(changes.parentId) ?? [];
        sortOrder = siblings.reduce((max, s) => Math.max(max, s.sortOrder), -1) + 1;
      }
      tx.update(collections)
        .set({
          ...changes,
          ...(sortOrder === undefined ? {} : { sortOrder }),
        })
        .where(and(eq(collections.id, id), eq(collections.userId, user.id)))
        .run();
    });
    return c.json(summaryOf(db, user.id, id), 200);
  });

  router.openapi(deleteCollection, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    const deleted = db.transaction((tx) => {
      const tree = loadCollectionTree(tx, user.id);
      if (!tree.byId.has(id)) throw new AppError('NOT_FOUND', 'Collection not found');
      const count = tree.descendants(id).length;
      // Sub-collections and bookmark links cascade; bookmarks stay.
      tx.delete(collections)
        .where(and(eq(collections.id, id), eq(collections.userId, user.id)))
        .run();
      return count;
    });
    return c.json({ collectionsDeleted: deleted }, 200);
  });

  return router;
}
