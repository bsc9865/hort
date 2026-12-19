import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  and,
  inArray,
  bookmarkCollections,
  sql,
  bookmarks,
  desc,
  eq,
  linkChecks,
  ne,
  type BookmarkRow,
  type Db,
  type DbExecutor,
} from '@hort/db';
import { enqueueJob } from '@hort/jobs';
import { HIGHLIGHT_START, isEmptyQuery, parseQuery } from '@hort/search';
import {
  bookmarkListQuerySchema,
  bookmarkListResponseSchema,
  bookmarkLookupQuerySchema,
  bookmarkLookupResponseSchema,
  bookmarkLookupManyRequestSchema,
  bookmarkLookupManyResponseSchema,
  bookmarkSchema,
  bulkRequestSchema,
  createBookmarksBatchRequestSchema,
  createBookmarksBatchResponseSchema,
  bulkResponseSchema,
  createBookmarkRequestSchema,
  duplicateListResponseSchema,
  mergeRequestSchema,
  mergeResponseSchema,
  undoResponseSchema,
  linkPreviewRequestSchema,
  linkPreviewResponseSchema,
  normalizeUrl,
  parseUserSettings,
  updateBookmarkRequestSchema,
  type MatchKind,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { assetUrl } from '../assets/store.js';
import { RateLimiter } from '../auth/rate-limit.js';
import { requireUser } from '../auth/require-user.js';
import { archivesOnSave, enqueueArchive } from '../archive/service.js';
import { createBookmarksBatch, lookupMany } from '../bookmarks/batch.js';
import { findDuplicates, mergeBookmarks } from '../bookmarks/duplicates.js';
import { runBulkAction, undoBulkAction } from '../bookmarks/bulk.js';
import { emitBookmarkEvent, snapshotForDelete } from '../webhooks/service.js';
import { FETCH_METADATA } from '../bookmarks/fetch-metadata-job.js';
import { loadRelations } from '../bookmarks/relations.js';
import { loadCollectionTree, setBookmarkCollections } from '../bookmarks/collections.js';
import { setBookmarkTags } from '../bookmarks/tags.js';
import { toApiBookmark } from '../bookmarks/serialize.js';
import { AppError } from '../errors.js';
import { afterCursor, cursorAfter, orderBy, sortKeyOf } from '../bookmarks/sort.js';
import { searchBookmarks, type SearchHit } from '../search/execute.js';
import { hybridSearch, meaningSearch, similarBookmarks } from '../ai/search.js';
import { userFeatures } from '../ai/settings.js';
import { enqueueAiIndex } from '../ai/job.js';
import { FetchFailedError, UrlNotAllowedError } from '../fetch/safe-fetch.js';
import { enqueueWatchPages } from '../watch/job.js';
import { setWatch } from '../watch/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';
import { newId } from '../sync/client-id.js';

const VIEW_STATUS = { library: 'active', catalog: 'catalog', trash: 'trashed' } as const;
const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});

const previewRoute = createRoute({
  method: 'post',
  path: '/link-preview',
  tags: ['Bookmarks'],
  summary: 'Fetch title, description and images of a URL (server-side)',
  description:
    'Used to prefill the "add bookmark" form. Images are cached by the server and returned as same-origin URLs. `existingBookmarkId` is set when the URL is already saved.',
  security,
  request: jsonBody(linkPreviewRequestSchema),
  responses: {
    200: json(linkPreviewResponseSchema, 'Metadata of the page.'),
    400: jsonError('Invalid URL (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    422: jsonError('The URL points to a blocked address (URL_NOT_ALLOWED).'),
    429: jsonError('Too many previews (RATE_LIMITED).'),
    502: jsonError('The page could not be fetched (FETCH_FAILED).'),
  },
});

const createBookmarkRoute = createRoute({
  method: 'post',
  path: '/bookmarks',
  tags: ['Bookmarks'],
  summary: 'Save a bookmark',
  description:
    'Saves immediately without network access; favicon, preview image and empty title/description are fetched in the background (`metadataState`).',
  security,
  request: jsonBody(createBookmarkRequestSchema),
  responses: {
    201: json(bookmarkSchema, 'The created bookmark.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const listBookmarksRoute = createRoute({
  method: 'get',
  path: '/bookmarks',
  tags: ['Bookmarks'],
  summary: 'List or search bookmarks',
  description:
    'Without `q`: newest first, `cursor` is the last id of the previous page. With `q` (search syntax in docs/search.md): ranked by relevance when the query contains text, `total` counts all matches and `highlights` mark the matches in title and description.',
  security,
  request: { query: bookmarkListQuerySchema },
  responses: {
    200: json(
      bookmarkListResponseSchema,
      'One page of bookmarks; pass `nextCursor` as `cursor` for the next.',
    ),
    400: jsonError('Invalid query (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const lookupBookmarkRoute = createRoute({
  method: 'get',
  path: '/bookmarks/lookup',
  tags: ['Bookmarks'],
  summary: 'Find the bookmark for a URL',
  description:
    'Answers whether a URL is already saved, without fetching the page (used by the browser extension). URLs are compared normalized (see `normalizedUrl`); the trash is not searched.',
  security,
  request: { query: bookmarkLookupQuerySchema },
  responses: {
    200: json(bookmarkLookupResponseSchema, 'The bookmark, or `bookmark: null`.'),
    400: jsonError('Not an http(s) URL (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const getBookmarkRoute = createRoute({
  method: 'get',
  path: '/bookmarks/{id}',
  tags: ['Bookmarks'],
  summary: 'Get a bookmark',
  security,
  request: { params: idParam },
  responses: {
    200: json(bookmarkSchema, 'The bookmark.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const updateBookmarkRoute = createRoute({
  method: 'patch',
  path: '/bookmarks/{id}',
  tags: ['Bookmarks'],
  summary: 'Update a bookmark',
  description:
    'Changing the URL fetches favicon and preview image again. Setting `status` on a trashed bookmark restores it.',
  security,
  request: { params: idParam, ...jsonBody(updateBookmarkRequestSchema) },
  responses: {
    200: json(bookmarkSchema, 'The updated bookmark.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const deleteBookmarkRoute = createRoute({
  method: 'delete',
  path: '/bookmarks/{id}',
  tags: ['Bookmarks'],
  summary: 'Move a bookmark to the trash',
  security,
  request: { params: idParam },
  responses: {
    204: { description: 'Moved to the trash.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const openedRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/opened',
  tags: ['Bookmarks'],
  summary: 'Count an opening of a bookmark',
  description:
    'Clients call this when the user opens a bookmark from Hort (list, cockpit, palette, extension). Raises `openCount` and sets `lastOpenedAt` without changing `updatedAt`. Does nothing when the user turned `trackOpens` off or the bookmark is in the trash. The data never leaves this server (ADR 0049).',
  security,
  request: { params: idParam },
  responses: {
    204: { description: 'Counted (or ignored).' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const bulkRoute = createRoute({
  method: 'post',
  path: '/bookmarks/bulk',
  tags: ['Bookmarks'],
  summary: 'Change many bookmarks at once',
  description:
    'Adds, removes or replaces tags, moves bookmarks to a collection, changes their status, moves them to the trash or deletes trashed ones for good – in one transaction. Ids of other users are skipped. Except for `deleteForever`, the response carries an `operationId` that undoes the whole operation for 30 days.',
  security,
  request: jsonBody(bulkRequestSchema),
  responses: {
    200: json(bulkResponseSchema, 'Number of changed bookmarks and the undo handle.'),
    400: jsonError('Invalid input or unknown collection (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const undoBulkRoute = createRoute({
  method: 'post',
  path: '/bookmarks/bulk/{id}/undo',
  tags: ['Bookmarks'],
  summary: 'Undo a bulk operation',
  description:
    'Restores tags, collections or status of the affected bookmarks as they were before the operation. Later edits to these fields are overwritten; deleted bookmarks, tags and collections are skipped.',
  security,
  request: { params: idParam },
  responses: {
    200: json(undoResponseSchema, 'Number of restored bookmarks.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such operation, or older than 30 days (NOT_FOUND).'),
    409: jsonError('The operation was already undone (CONFLICT).'),
  },
});

const duplicatesRoute = createRoute({
  method: 'get',
  path: '/bookmarks/duplicates',
  tags: ['Bookmarks'],
  summary: 'Find duplicate bookmarks',
  description:
    'Groups bookmarks that point to the same address (compared normalized: http/https, `www.`, trailing slashes, tracking parameters and fragments do not matter). Library and catalog; the trash is ignored. Largest groups first, at most 100.',
  security,
  responses: {
    200: json(duplicateListResponseSchema, 'Duplicate groups with a suggested bookmark to keep.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const mergeRoute = createRoute({
  method: 'post',
  path: '/bookmarks/merge',
  tags: ['Bookmarks'],
  summary: 'Merge bookmarks into one',
  description:
    'The kept bookmark gets the tags, collections and cockpit places of the others, their notes (appended), missing title, description and images, the summed open count and the oldest save date. The merged bookmarks move to the trash.',
  security,
  request: jsonBody(mergeRequestSchema),
  responses: {
    200: json(mergeResponseSchema, 'The kept bookmark after the merge.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('A bookmark does not exist or is in the trash (NOT_FOUND).'),
  },
});

const batchRoute = createRoute({
  method: 'post',
  path: '/bookmarks/batch',
  tags: ['Bookmarks'],
  summary: 'Save many bookmarks at once',
  description:
    'Saves up to 100 addresses in one transaction with shared tags and collections, optionally in a new collection (`newCollectionName`). Addresses already saved or repeated in the request are skipped unless `skipDuplicates` is false. Used by the browser extension for "save all tabs".',
  security,
  request: jsonBody(createBookmarksBatchRequestSchema),
  responses: {
    201: json(createBookmarksBatchResponseSchema, 'Ids of the new bookmarks and skipped count.'),
    400: jsonError('Invalid input or unknown collection (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const lookupManyRoute = createRoute({
  method: 'post',
  path: '/bookmarks/lookup',
  tags: ['Bookmarks'],
  summary: 'Find the bookmarks for many URLs',
  description:
    'Like `GET /bookmarks/lookup` for up to 100 URLs at once (normalized comparison, trash excluded).',
  security,
  request: jsonBody(bookmarkLookupManyRequestSchema),
  responses: {
    200: json(bookmarkLookupManyResponseSchema, 'The URLs that are already saved.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

/** A bookmark of the signed-in user (404 for other users' bookmarks – no existence leak). */
function findOwnBookmark(db: Db, userId: string, id: string): BookmarkRow {
  const row = db
    .select()
    .from(bookmarks)
    .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, userId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
  return row;
}

/** A collection and its sub-collections; empty for unknown or foreign ids (→ no results). */
function collectionScope(db: Db, userId: string, collectionId: string): string[] {
  const tree = loadCollectionTree(db, userId);
  return tree.byId.has(collectionId) ? tree.descendants(collectionId) : [];
}

/**
 * Restored bookmarks whose metadata never loaded (trashed right after saving: the job skips
 * trashed ones) get it now (review 3, N-K5). Returns whether a job was queued.
 */
function enqueuePendingMetadata(db: DbExecutor, ids: string[]): boolean {
  if (ids.length === 0) return false;
  const pending = db
    .select({ id: bookmarks.id })
    .from(bookmarks)
    .where(
      and(
        inArray(bookmarks.id, ids),
        eq(bookmarks.metadataState, 'pending'),
        ne(bookmarks.status, 'trashed'),
      ),
    )
    .all();
  for (const { id } of pending) enqueueMetadata(db, id);
  return pending.length > 0;
}

/** `applyRules`: a new bookmark, on-save rules run once the metadata is loaded (ADR 0045). */
function enqueueMetadata(db: DbExecutor, bookmarkId: string, applyRules = false): void {
  enqueueJob(
    db,
    FETCH_METADATA,
    { bookmarkId, ...(applyRules ? { applyRules } : {}) },
    { dedupeKey: `${FETCH_METADATA}:${bookmarkId}`, maxAttempts: 3 },
  );
}

/**
 * How each hit was found (ADR 0089): by meaning only, in its own text (title, description –
 * also tags, address and note, which have no marks), or only in the archived text.
 */
export function matchKinds(
  ids: string[],
  highlights: Record<
    string,
    { title: string | null; description: string | null; content?: string | null | undefined }
  >,
  byMeaning: Set<string>,
): Record<string, MatchKind> {
  const marked = (value: string | null | undefined) =>
    typeof value === 'string' && value.includes(HIGHLIGHT_START);
  const kinds: Record<string, MatchKind> = {};
  for (const id of ids) {
    const highlight = highlights[id];
    if (byMeaning.has(id)) kinds[id] = 'meaning';
    else if (
      highlight &&
      !marked(highlight.title) &&
      !marked(highlight.description) &&
      marked(highlight.content)
    )
      kinds[id] = 'content';
    else kinds[id] = 'text';
  }
  return kinds;
}

export function bookmarkRoutes() {
  const previewLimiter = new RateLimiter(30, 60 * 1000);
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(previewRoute, async (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const limit = previewLimiter.hit(user.id);
    if (!limit.allowed) {
      c.header('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      throw new AppError('RATE_LIMITED', 'Too many previews');
    }

    const { url } = c.req.valid('json');
    let meta;
    try {
      meta = await services.metadata.fetch(url, c.req.raw.signal);
    } catch (error) {
      if (error instanceof UrlNotAllowedError) throw new AppError('URL_NOT_ALLOWED', error.message);
      if (error instanceof FetchFailedError) throw new AppError('FETCH_FAILED', error.message);
      throw error;
    }

    // A live one first; one in the trash can be restored instead of saving the address twice.
    const matches = db
      .select({ id: bookmarks.id, status: bookmarks.status })
      .from(bookmarks)
      .where(and(eq(bookmarks.userId, user.id), eq(bookmarks.normalizedUrl, normalizeUrl(url))))
      .all();
    const existing = matches.find((row) => row.status !== 'trashed') ?? matches[0];

    return c.json(
      {
        finalUrl: meta.finalUrl,
        title: meta.title,
        description: meta.description,
        faviconUrl: assetUrl(meta.faviconAssetId),
        previewImageUrl: assetUrl(meta.previewImageAssetId),
        existingBookmarkId: existing?.id ?? null,
        existingInTrash: existing?.status === 'trashed',
      },
      200,
    );
  });

  router.openapi(createBookmarkRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const body = c.req.valid('json');

    const row = db.transaction((tx) => {
      const created = tx
        .insert(bookmarks)
        .values({
          id: newId(tx, bookmarks, body.id),
          userId: user.id,
          url: body.url,
          normalizedUrl: normalizeUrl(body.url),
          title: body.title ?? '',
          description: body.description ?? '',
          note: body.note ?? '',
          status: body.status ?? 'active',
          source: body.source ?? 'api',
          remindAt: body.remindAt ? new Date(body.remindAt) : null,
          metadataState: 'pending',
        })
        .returning()
        .get();
      if (body.tags) setBookmarkTags(tx, user.id, created.id, body.tags);
      if (body.watchChanges) setWatch(tx, user.id, created.id, true);
      if (body.collectionIds) {
        setBookmarkCollections(tx, user.id, created.id, body.collectionIds);
      }
      enqueueMetadata(tx, created.id, true);
      if (services.archive.available && archivesOnSave(user.settings)) {
        enqueueArchive(tx, created.id);
      }
      return created;
    });
    emitBookmarkEvent(db, user.id, 'bookmark.created', [row.id]);
    if (body.watchChanges) enqueueWatchPages(db);
    enqueueAiIndex(db, c.var.deps.config);
    services.worker.notify();
    return c.json(toApiBookmark(row, loadRelations(db, user.id, [row.id]).get(row.id)), 201);
  });

  router.openapi(listBookmarksRoute, async (c) => {
    const user = requireUser(c);
    const { db, config, services } = c.var.deps;
    const {
      cursor,
      limit,
      status,
      view,
      collectionId,
      q,
      similarTo,
      mode,
      sort = 'newest',
    } = c.req.valid('query');
    const started = performance.now();
    const tookMs = () => Math.round(performance.now() - started);
    const ai = { db, config, cache: services.ai.cache };
    const semantic = userFeatures(db, config, user).semanticSearch;
    // Ranked results page by offset.
    const offset = Math.max(0, Number.parseInt(cursor ?? '0', 10) || 0);
    const rowsInOrder = (ids: string[]) => {
      const rows =
        ids.length === 0 ? [] : db.select().from(bookmarks).where(inArray(bookmarks.id, ids)).all();
      const byId = new Map(rows.map((row) => [row.id, row]));
      return ids.flatMap((id) => {
        const row = byId.get(id);
        return row ? [row] : [];
      });
    };

    // "Find similar" (ADR 0047): closest in meaning, empty without semantic search.
    if (similarTo !== undefined) {
      const found = semantic
        ? similarBookmarks(ai, user.id, similarTo, { limit, offset })
        : { ids: [], total: 0 };
      const rows = rowsInOrder(found.ids);
      const relations = loadRelations(
        db,
        user.id,
        rows.map((row) => row.id),
      );
      return c.json(
        {
          items: rows.map((row) => toApiBookmark(row, relations.get(row.id))),
          nextCursor:
            offset + found.ids.length < found.total ? String(offset + found.ids.length) : null,
          total: found.total,
          highlights: {},
          semantic: true,
          semanticIds: rows.map((row) => row.id),
        },
        200,
      );
    }

    // A smart list shows the results of its saved search (ADR 0044); a search typed on top of
    // it already carries the saved search, as the web app does for `in:` (see FilterBar).
    const smart =
      collectionId && !q?.trim()
        ? loadCollectionTree(db, user.id).byId.get(collectionId)?.smartQuery
        : undefined;
    const parsed = parseQuery(smart ?? q ?? '');
    if (!isEmptyQuery(parsed)) {
      // Search modes (ADR 0089): own text or archived text only, or meaning only.
      if (mode === 'text' || mode === 'content') {
        parsed.filters.push({
          kind: 'archive',
          value: mode === 'content' ? 'only' : 'no',
          negated: false,
        });
      }
      if (mode === 'meaning') {
        const found = semantic ? await meaningSearch(ai, user.id, parsed, { limit, offset }) : null;
        const ids = found?.ids ?? [];
        const rows = rowsInOrder(ids);
        const relations = loadRelations(
          db,
          user.id,
          rows.map((row) => row.id),
        );
        return c.json(
          {
            items: rows.map((row) => toApiBookmark(row, relations.get(row.id))),
            nextCursor:
              found && offset + ids.length < found.total ? String(offset + ids.length) : null,
            total: found?.total ?? 0,
            highlights: {},
            semantic: found !== null,
            semanticIds: rows.map((row) => row.id),
            matchKinds: Object.fromEntries(rows.map((row) => [row.id, 'meaning' as const])),
            tookMs: tookMs(),
          },
          200,
        );
      }
      const hybrid =
        semantic && mode !== 'text' && mode !== 'content'
          ? await hybridSearch(ai, user.id, parsed, { limit, offset })
          : null;
      if (hybrid) {
        const rows = rowsInOrder(hybrid.hits.map((hit) => hit.id));
        const relations = loadRelations(
          db,
          user.id,
          rows.map((row) => row.id),
        );
        const highlights: Record<string, NonNullable<SearchHit['highlight']>> = {};
        for (const hit of hybrid.hits) if (hit.highlight) highlights[hit.id] = hit.highlight;
        return c.json(
          {
            items: rows.map((row) => toApiBookmark(row, relations.get(row.id))),
            nextCursor:
              offset + hybrid.hits.length < hybrid.total
                ? String(offset + hybrid.hits.length)
                : null,
            total: hybrid.total,
            highlights,
            semantic: true,
            semanticIds: hybrid.semanticIds,
            matchKinds: matchKinds(
              rows.map((row) => row.id),
              highlights,
              new Set(hybrid.semanticIds),
            ),
            tookMs: tookMs(),
          },
          200,
        );
      }
      // Search results are ranked, so the cursor is an offset into the ranking.
      const { hits, total } = searchBookmarks(db, user.id, parsed, { limit, offset });
      const relations = loadRelations(
        db,
        user.id,
        hits.map((hit) => hit.row.id),
      );
      const highlights: Record<
        string,
        { title: string | null; description: string | null; content: string | null }
      > = {};
      for (const hit of hits) if (hit.highlight) highlights[hit.row.id] = hit.highlight;
      return c.json(
        {
          items: hits.map((hit) => toApiBookmark(hit.row, relations.get(hit.row.id))),
          nextCursor: offset + hits.length < total ? String(offset + hits.length) : null,
          total,
          highlights,
          matchKinds: matchKinds(
            hits.map((hit) => hit.row.id),
            highlights,
            new Set(),
          ),
          tookMs: tookMs(),
        },
        200,
      );
    }

    const inListing = and(
      eq(bookmarks.userId, user.id),
      status
        ? eq(bookmarks.status, status)
        : view
          ? eq(bookmarks.status, VIEW_STATUS[view])
          : ne(bookmarks.status, 'trashed'),
      collectionId
        ? inArray(
            bookmarks.id,
            db
              .select({ id: bookmarkCollections.bookmarkId })
              .from(bookmarkCollections)
              .where(
                inArray(
                  bookmarkCollections.collectionId,
                  collectionScope(db, user.id, collectionId),
                ),
              ),
          )
        : undefined,
    );
    // The chosen order (ADR 0106); its key is read along, so the cursor can continue after it.
    const sortKey = sortKeyOf(sort);
    const rows = db
      .select({ row: bookmarks, key: sortKey ?? sql<null>`null` })
      .from(bookmarks)
      .where(and(inListing, afterCursor(sort, cursor)))
      .orderBy(...orderBy(sort))
      .limit(limit + 1)
      .all();
    const page = rows.slice(0, limit).map((entry) => entry.row);
    const last = rows.length > limit ? rows[limit - 1] : undefined;
    const relations = loadRelations(
      db,
      user.id,
      page.map((row) => row.id),
    );
    return c.json(
      {
        items: page.map((row) => toApiBookmark(row, relations.get(row.id))),
        nextCursor: last ? cursorAfter(sort, last.row.id, last.key) : null,
        // Cheap on the (user, status) index; lets clients show counts like "12 in the trash".
        total:
          db
            .select({ n: sql<number>`count(*)` })
            .from(bookmarks)
            .where(inListing)
            .get()?.n ?? 0,
        highlights: {},
      },
      200,
    );
  });

  // Registered before /bookmarks/{id}, which would otherwise match "duplicates".
  router.openapi(duplicatesRoute, (c) => {
    const user = requireUser(c);
    return c.json(findDuplicates(c.var.deps.db, user.id), 200);
  });

  router.openapi(mergeRoute, (c) => {
    const user = requireUser(c);
    const { keepId, mergeIds } = c.req.valid('json');
    const result = mergeBookmarks(c.var.deps.db, user.id, keepId, mergeIds);
    // The kept bookmark gained tags and collections; the others went to the trash.
    if (emitBookmarkEvent(c.var.deps.db, user.id, 'bookmark.updated', [keepId, ...mergeIds]) > 0) {
      c.var.deps.services.worker.notify();
    }
    return c.json(result, 200);
  });

  // Registered before /bookmarks/{id}, which would otherwise match "lookup".
  router.openapi(lookupBookmarkRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const row = db
      .select()
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.userId, user.id),
          eq(bookmarks.normalizedUrl, normalizeUrl(c.req.valid('query').url)),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .orderBy(desc(bookmarks.createdAt))
      .get();
    const bookmark = row
      ? toApiBookmark(row, loadRelations(db, user.id, [row.id]).get(row.id))
      : null;
    return c.json({ bookmark }, 200);
  });

  router.openapi(getBookmarkRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const row = findOwnBookmark(db, user.id, c.req.valid('param').id);
    return c.json(toApiBookmark(row, loadRelations(db, user.id, [row.id]).get(row.id)), 200);
  });

  router.openapi(updateBookmarkRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const existing = findOwnBookmark(db, user.id, c.req.valid('param').id);
    const {
      tags: tagNames,
      collectionIds,
      remindAt,
      watchChanges,
      ...changes
    } = c.req.valid('json');
    const urlChanged = changes.url !== undefined && changes.url !== existing.url;
    if (urlChanged && existing.type !== 'link') {
      throw new AppError('VALIDATION_FAILED', 'Notes and uploaded files have no web address', [
        { path: ['url'], code: 'not_a_link' },
      ]);
    }

    const row = db.transaction((tx) => {
      const updated = tx
        .update(bookmarks)
        .set({
          ...changes,
          ...(remindAt === undefined ? {} : { remindAt: remindAt ? new Date(remindAt) : null }),
          // Always touch the row, also when only the tags change.
          updatedAt: new Date(),
          ...(urlChanged && changes.url
            ? { normalizedUrl: normalizeUrl(changes.url), metadataState: 'pending' as const }
            : {}),
          // Setting a status on a trashed bookmark restores it.
          ...(changes.status && existing.status === 'trashed' ? { trashedAt: null } : {}),
        })
        .where(eq(bookmarks.id, existing.id))
        .returning()
        .get();
      if (tagNames) setBookmarkTags(tx, user.id, existing.id, tagNames);
      if (collectionIds) setBookmarkCollections(tx, user.id, existing.id, collectionIds);
      if (watchChanges !== undefined) setWatch(tx, user.id, existing.id, watchChanges);
      if (urlChanged) enqueueMetadata(tx, existing.id);
      // The old check result belongs to the old address.
      if (urlChanged) tx.delete(linkChecks).where(eq(linkChecks.bookmarkId, existing.id)).run();
      return updated;
    });
    const queued = emitBookmarkEvent(db, user.id, 'bookmark.updated', [row.id]);
    const restored =
      existing.status === 'trashed' &&
      row.status !== 'trashed' &&
      enqueuePendingMetadata(db, [row.id]);
    // A newly watched page gets its baseline soon (ADR 0055).
    if (watchChanges) enqueueWatchPages(db);
    // Semantic index (ADR 0047) follows edits right away.
    const indexing = enqueueAiIndex(db, c.var.deps.config);
    if (urlChanged || queued > 0 || indexing || restored) services.worker.notify();
    return c.json(toApiBookmark(row, loadRelations(db, user.id, [row.id]).get(row.id)), 200);
  });

  router.openapi(batchRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const result = createBookmarksBatch(db, user.id, c.req.valid('json'));
    if (services.archive.available && archivesOnSave(user.settings)) {
      db.transaction((tx) => {
        for (const id of result.createdIds) enqueueArchive(tx, id);
      });
    }
    emitBookmarkEvent(db, user.id, 'bookmark.created', result.createdIds);
    if (result.createdIds.length > 0) services.worker.notify();
    return c.json(result, 201);
  });

  router.openapi(lookupManyRoute, (c) => {
    const user = requireUser(c);
    return c.json(lookupMany(c.var.deps.db, user.id, c.req.valid('json').urls), 200);
  });

  router.openapi(bulkRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const { ids, action } = c.req.valid('json');
    // Deleted bookmarks are gone afterwards: remember what receivers should hear about them.
    const gone = action.type === 'deleteForever' ? snapshotForDelete(db, user.id, ids) : [];
    const { affectedIds, ...result } = runBulkAction(db, user.id, ids, action);
    const queued =
      action.type === 'deleteForever'
        ? emitBookmarkEvent(
            db,
            user.id,
            'bookmark.deleted',
            gone.filter((b) => affectedIds.includes(b.id)),
          )
        : emitBookmarkEvent(db, user.id, 'bookmark.updated', affectedIds);
    const restored = action.type === 'setStatus' && enqueuePendingMetadata(db, affectedIds);
    if (queued > 0 || restored) services.worker.notify();
    return c.json(result, 200);
  });

  router.openapi(undoBulkRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const { restoredIds, ...result } = undoBulkAction(db, user.id, c.req.valid('param').id);
    const queued = emitBookmarkEvent(db, user.id, 'bookmark.updated', restoredIds);
    // Undoing "move to trash" restores bookmarks too.
    if (enqueuePendingMetadata(db, restoredIds) || queued > 0) services.worker.notify();
    return c.json(result, 200);
  });

  router.openapi(deleteBookmarkRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const existing = findOwnBookmark(db, user.id, c.req.valid('param').id);
    db.update(bookmarks)
      .set({ status: 'trashed', trashedAt: new Date() })
      .where(eq(bookmarks.id, existing.id))
      .run();
    // Moving to the trash is a change (status "trashed"); deleting for good is bookmark.deleted.
    if (emitBookmarkEvent(db, user.id, 'bookmark.updated', [existing.id]) > 0) {
      c.var.deps.services.worker.notify();
    }
    return c.body(null, 204);
  });

  router.openapi(openedRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const existing = findOwnBookmark(db, user.id, c.req.valid('param').id);
    if (existing.status !== 'trashed' && parseUserSettings(user.settings).trackOpens) {
      db.update(bookmarks)
        .set({
          openCount: sql`${bookmarks.openCount} + 1`,
          lastOpenedAt: new Date(),
          // Opening is no edit: keeps the sort order and the semantic index (ADR 0047) as is.
          updatedAt: sql`${bookmarks.updatedAt}`,
        })
        .where(eq(bookmarks.id, existing.id))
        .run();
    }
    return c.body(null, 204);
  });

  return router;
}
