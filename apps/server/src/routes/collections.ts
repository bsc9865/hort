import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  and,
  bookmarkCollections,
  bookmarks,
  collections,
  eq,
  inArray,
  ne,
  sql,
  type Db,
} from '@hort/db';
import {
  collectionListResponseSchema,
  collectionSummarySchema,
  createCollectionRequestSchema,
  dashboardColorSchema,
  deleteCollectionQuerySchema,
  isCollectionIcon,
  deleteCollectionResponseSchema,
  updateCollectionRequestSchema,
  type CollectionSummary,
} from '@hort/shared';
import { isEmptyQuery, parseQuery } from '@hort/search';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { chunks, runBulkAction } from '../bookmarks/bulk.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
import { searchBookmarks } from '../search/execute.js';
import { AppError } from '../errors.js';
import { memberCounts } from '../collections/sharing.js';
import { json, jsonBody, jsonError, security } from './openapi.js';
import { newId } from '../sync/client-id.js';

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
  summary: 'Create a collection or smart list',
  description:
    'New collections go to the end of their parent. With `smartQuery` it becomes a smart list: a saved search (docs/search.md) whose results it shows. Smart lists hold no bookmarks of their own and cannot have sub-collections.',
  security,
  request: jsonBody(createCollectionRequestSchema),
  responses: {
    201: json(collectionSummarySchema, 'The new collection.'),
    400: jsonError(
      'Invalid input, unknown parent, a smart list as parent or an empty search (VALIDATION_FAILED).',
    ),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const updateCollection = createRoute({
  method: 'patch',
  path: '/collections/{id}',
  tags,
  summary: 'Rename, recolor or move a collection',
  description:
    '`parentId` moves the collection with everything below it; it cannot be moved into itself, one of its sub-collections or a smart list. `smartQuery` changes the search of a smart list.',
  security,
  request: { params: idParam, ...jsonBody(updateCollectionRequestSchema) },
  responses: {
    200: json(collectionSummarySchema, 'The updated collection.'),
    400: jsonError(
      'Invalid input, unknown parent, a cycle, a smart list as parent or `smartQuery` on a normal collection (VALIDATION_FAILED).',
    ),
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
    'By default the bookmarks stay; they only leave the deleted collections. With `bookmarks=trash` every bookmark in the collection or its sub-collections moves to the trash first (one undoable operation, also when it is in other collections).',
  security,
  request: { params: idParam, query: deleteCollectionQuerySchema },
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

/** Matches of a saved search (trash excluded unless it asks for is:trashed). */
function smartCount(db: Db, userId: string, query: string): number {
  const parsed = parseQuery(query);
  if (isEmptyQuery(parsed)) return 0;
  return searchBookmarks(db, userId, parsed, { limit: 1, offset: 0 }).total;
}

/** A saved search must contain something the search understands (not only spaces or "-"). */
function assertSearch(query: string) {
  if (isEmptyQuery(parseQuery(query))) {
    throw new AppError('VALIDATION_FAILED', 'The search of a smart list is empty', [
      { path: ['smartQuery'], code: 'too_small' },
    ]);
  }
}

const smartParentError = () =>
  new AppError('VALIDATION_FAILED', 'Smart lists cannot have sub-collections', [
    { path: ['parentId'], code: 'invalid_value' },
  ]);

/** The listing with paths and bookmark counts (trash excluded; smart lists: their matches). */
export function listing(db: Db, userId: string) {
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
      icon: isCollectionIcon(node.icon) ? node.icon : null,
      bookmarkCount:
        node.smartQuery === null
          ? (countById.get(node.id) ?? 0)
          : smartCount(db, userId, node.smartQuery),
      memberCount: members.get(node.id) ?? 0,
      smartQuery: node.smartQuery,
    }));
}

function summaryOf(db: Db, userId: string, id: string) {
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
    if (body.smartQuery !== undefined) assertSearch(body.smartQuery);
    const id = db.transaction((tx) => {
      const tree = loadCollectionTree(tx, user.id);
      const parent = parentId === null ? undefined : tree.byId.get(parentId);
      if (parentId !== null && !parent) {
        throw new AppError('VALIDATION_FAILED', 'Unknown parent collection');
      }
      if (parent && parent.smartQuery !== null) throw smartParentError();
      const siblings = tree.children.get(parentId) ?? [];
      const sortOrder = siblings.reduce((max, s) => Math.max(max, s.sortOrder), -1) + 1;
      return tx
        .insert(collections)
        .values({
          id: newId(tx, collections, body.id),
          userId: user.id,
          parentId,
          name: body.name,
          color: body.color ?? null,
          icon: body.icon ?? null,
          sortOrder,
          isSmart: body.smartQuery !== undefined,
          smartQuery: body.smartQuery ?? null,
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
      if (changes.smartQuery !== undefined) {
        if (node.smartQuery === null) {
          throw new AppError('VALIDATION_FAILED', 'Only smart lists have a search', [
            { path: ['smartQuery'], code: 'invalid_value' },
          ]);
        }
        assertSearch(changes.smartQuery);
      }
      let sortOrder: number | undefined;
      if (changes.parentId !== undefined && changes.parentId !== node.parentId) {
        if (changes.parentId !== null) {
          const parent = tree.byId.get(changes.parentId);
          if (!parent) {
            throw new AppError('VALIDATION_FAILED', 'Unknown parent collection');
          }
          if (parent.smartQuery !== null) throw smartParentError();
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
    const { services } = c.var.deps;
    const { id } = c.req.valid('param');
    const { bookmarks: what } = c.req.valid('query');
    const tree = loadCollectionTree(db, user.id);
    if (!tree.byId.has(id)) throw new AppError('NOT_FOUND', 'Collection not found');
    const scope = tree.descendants(id);
    let trashed: string[] = [];
    if (what === 'trash') {
      const inside = [
        ...new Set(
          chunks(scope).flatMap((part) =>
            db
              .select({ id: bookmarkCollections.bookmarkId })
              .from(bookmarkCollections)
              .where(inArray(bookmarkCollections.collectionId, part))
              .all()
              .map((row) => row.id),
          ),
        ),
      ];
      // The usual bulk trash: undoable, and restored bookmarks come back where they were.
      trashed = runBulkAction(db, user.id, inside, { type: 'trash' }).affectedIds;
      if (emitBookmarkEvent(db, user.id, 'bookmark.updated', trashed) > 0) services.worker.notify();
    }
    // Sub-collections and bookmark links cascade.
    db.delete(collections)
      .where(and(eq(collections.id, id), eq(collections.userId, user.id)))
      .run();
    return c.json({ collectionsDeleted: scope.length, bookmarksTrashed: trashed.length }, 200);
  });

  return router;
}
