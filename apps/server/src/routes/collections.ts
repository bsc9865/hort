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
  collectionPositionRequestSchema,
  collectionSummarySchema,
  createCollectionRequestSchema,
  dashboardColorSchema,
  deleteCollectionQuerySchema,
  isCollectionIcon,
  deleteCollectionResponseSchema,
  mergeCollectionRequestSchema,
  mergeCollectionResponseSchema,
  updateCollectionRequestSchema,
  type CollectionSummary,
} from '@hort/shared';
import { isEmptyQuery, parseQuery } from '@hort/search';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { chunks, runBulkAction } from '../bookmarks/bulk.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
import { buildEpub } from '../export/epub.js';
import { EPUB_CHAPTERS_MAX, epubFileName, readerChapters } from '../export/epub-service.js';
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

const mergeCollection = createRoute({
  method: 'post',
  path: '/collections/{id}/merge',
  tags,
  summary: 'Merge a collection into another',
  description:
    "Every bookmark of the collection is added to the target (bookmarks already there stay once), its sub-collections move below the target, then the collection is deleted. Smart lists cannot be merged. The collection's shares end with it.",
  security,
  request: { params: idParam, ...jsonBody(mergeCollectionRequestSchema) },
  responses: {
    200: json(mergeCollectionResponseSchema, 'The target and how many bookmarks were added.'),
    400: jsonError(
      'The target is the collection itself, one of its sub-collections or a smart list (VALIDATION_FAILED).',
    ),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such collection (NOT_FOUND).'),
  },
});

const positionCollection = createRoute({
  method: 'put',
  path: '/collections/{id}/position',
  tags,
  summary: 'Move a collection to a place in the tree',
  description:
    'Puts the collection (with everything below it) under `parentId` (null = top level) at `index` among its new siblings – drag and drop in the tree. Not into itself, one of its sub-collections or a smart list.',
  security,
  request: { params: idParam, ...jsonBody(collectionPositionRequestSchema) },
  responses: {
    200: json(collectionListResponseSchema, 'Collections in their new order.'),
    400: jsonError(
      'The target is the collection itself, one of its sub-collections or a smart list (VALIDATION_FAILED).',
    ),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such collection (NOT_FOUND).'),
  },
});

const sortCollections = createRoute({
  method: 'post',
  path: '/collections/sort-by-name',
  tags,
  summary: 'Sort all collections by name',
  description:
    "Sets the order of every level of the tree alphabetically (in the user's language, ignoring case).",
  security,
  responses: {
    200: json(collectionListResponseSchema, 'Collections in their new order.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const collectionEpub = createRoute({
  method: 'get',
  path: '/collections/{id}/epub',
  tags,
  summary: 'A collection as an e-book (EPUB)',
  description: `The headers X-Hort-Epub-Articles and X-Hort-Epub-Bookmarks say how many articles made it in. One chapter per bookmark with an archived reader view (sub-collections included, newest first, at most ${String(EPUB_CHAPTERS_MAX)}) – for e-readers (ADR 0096).`,
  security,
  request: { params: idParam },
  responses: {
    200: {
      description: 'The EPUB file.',
      content: { 'application/epub+zip': { schema: z.string() } },
    },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such collection, or none of its bookmarks has a reader view (NOT_FOUND).'),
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

  router.openapi(collectionEpub, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const tree = loadCollectionTree(db, user.id);
    const node = tree.byId.get(c.req.valid('param').id);
    if (!node) throw new AppError('NOT_FOUND', 'Collection not found');
    const ids = db
      .selectDistinct({ id: bookmarks.id, createdAt: bookmarks.createdAt })
      .from(bookmarkCollections)
      .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
      .where(
        and(
          inArray(bookmarkCollections.collectionId, tree.descendants(node.id)),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .all()
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((row) => row.id);
    const chapters = readerChapters(db, services.archive.files, user.id, ids).slice(
      0,
      EPUB_CHAPTERS_MAX,
    );
    if (chapters.length === 0)
      throw new AppError('NOT_FOUND', 'No reader views in this collection');
    const title = summaryOf(db, user.id, node.id).path;
    const book = buildEpub({ title, lang: user.locale, chapters });
    return c.body(new Uint8Array(book), 200, {
      'Content-Type': 'application/epub+zip',
      'Content-Disposition': `attachment; filename="${epubFileName(node.name)}"`,
      // How many of the collection's bookmarks made it in (the others have no reader view).
      'X-Hort-Epub-Articles': String(chapters.length),
      'X-Hort-Epub-Bookmarks': String(ids.length),
    });
  });

  router.openapi(mergeCollection, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    const { targetId } = c.req.valid('json');
    const moved = db.transaction((tx) => {
      const tree = loadCollectionTree(tx, user.id);
      const source = tree.byId.get(id);
      const target = tree.byId.get(targetId);
      if (!source || !target) throw new AppError('NOT_FOUND', 'Collection not found');
      if (tree.descendants(id).includes(targetId)) {
        throw new AppError(
          'VALIDATION_FAILED',
          'A collection cannot be merged into itself or one of its sub-collections',
          [{ path: ['targetId'], code: 'invalid_value' }],
        );
      }
      if (source.smartQuery !== null || target.smartQuery !== null) {
        throw new AppError('VALIDATION_FAILED', 'Smart lists cannot be merged', [
          { path: ['targetId'], code: 'invalid_value' },
        ]);
      }
      const inside = tx
        .select({ bookmarkId: bookmarkCollections.bookmarkId })
        .from(bookmarkCollections)
        .where(eq(bookmarkCollections.collectionId, id))
        .all()
        .map((row) => row.bookmarkId);
      let added = 0;
      for (const part of chunks(inside)) {
        added += tx
          .insert(bookmarkCollections)
          .values(part.map((bookmarkId) => ({ bookmarkId, collectionId: targetId })))
          // Already in the target: it stays there once.
          .onConflictDoNothing()
          .run().changes;
      }
      // Sub-collections go to the end of the target, in their order.
      const below = tree.children.get(targetId) ?? [];
      let next = below.reduce((max, s) => Math.max(max, s.sortOrder), -1) + 1;
      for (const child of tree.children.get(id) ?? []) {
        tx.update(collections)
          .set({ parentId: targetId, sortOrder: next })
          .where(and(eq(collections.id, child.id), eq(collections.userId, user.id)))
          .run();
        next += 1;
      }
      tx.delete(collections)
        .where(and(eq(collections.id, id), eq(collections.userId, user.id)))
        .run();
      return added;
    });
    return c.json({ target: summaryOf(db, user.id, targetId), bookmarksMoved: moved }, 200);
  });

  router.openapi(positionCollection, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    const { parentId, index } = c.req.valid('json');
    db.transaction((tx) => {
      const tree = loadCollectionTree(tx, user.id);
      if (!tree.byId.has(id)) throw new AppError('NOT_FOUND', 'Collection not found');
      if (parentId !== null) {
        const parent = tree.byId.get(parentId);
        if (!parent) {
          throw new AppError('VALIDATION_FAILED', 'Unknown parent collection', [
            { path: ['parentId'], code: 'invalid_value' },
          ]);
        }
        if (parent.smartQuery !== null) throw smartParentError();
        if (tree.descendants(id).includes(parentId)) {
          throw new AppError(
            'VALIDATION_FAILED',
            'A collection cannot be moved into itself or one of its sub-collections',
            [{ path: ['parentId'], code: 'invalid_value' }],
          );
        }
      }
      // The new siblings in their order, with the moved one at its place; numbered afresh.
      const siblings = (tree.children.get(parentId) ?? [])
        .filter((node) => node.id !== id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((node) => node.id);
      siblings.splice(Math.min(index, siblings.length), 0, id);
      siblings.forEach((siblingId, order) => {
        const node = tree.byId.get(siblingId);
        if (siblingId !== id && node?.sortOrder === order) return;
        tx.update(collections)
          .set(siblingId === id ? { parentId, sortOrder: order } : { sortOrder: order })
          .where(and(eq(collections.id, siblingId), eq(collections.userId, user.id)))
          .run();
      });
    });
    return c.json({ items: listing(db, user.id) }, 200);
  });

  router.openapi(sortCollections, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const collator = new Intl.Collator(user.locale, { sensitivity: 'base', numeric: true });
    db.transaction((tx) => {
      const tree = loadCollectionTree(tx, user.id);
      for (const siblings of tree.children.values()) {
        const sorted = [...siblings].sort((a, b) => collator.compare(a.name, b.name));
        sorted.forEach((node, index) => {
          if (node.sortOrder === index) return;
          tx.update(collections)
            .set({ sortOrder: index })
            .where(and(eq(collections.id, node.id), eq(collections.userId, user.id)))
            .run();
        });
      }
    });
    return c.json({ items: listing(db, user.id) }, 200);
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
