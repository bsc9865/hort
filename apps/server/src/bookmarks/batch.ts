import {
  and,
  bookmarks,
  collections,
  eq,
  inArray,
  isNull,
  ne,
  sql,
  type Db,
  type DbExecutor,
} from '@hort/db';
import { enqueueJob } from '@hort/jobs';
import {
  normalizeUrl,
  type BookmarkLookupManyResponse,
  type CreateBookmarksBatchResponse,
  type createBookmarksBatchRequestSchema,
} from '@hort/shared';
import type { z } from 'zod';
import { setBookmarkCollections } from './collections.js';
import { FETCH_METADATA } from './fetch-metadata-job.js';
import { setBookmarkTags } from './tags.js';

type BatchRequest = z.output<typeof createBookmarksBatchRequestSchema>;

/** Saved (not trashed) bookmarks of the user by normalized URL. */
function savedByNormalizedUrl(db: DbExecutor, userId: string, urls: string[]) {
  const normalized = [...new Set(urls.map(normalizeUrl))];
  if (normalized.length === 0) return new Map<string, string>();
  return new Map(
    db
      .select({ id: bookmarks.id, normalizedUrl: bookmarks.normalizedUrl })
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.userId, userId),
          inArray(bookmarks.normalizedUrl, normalized),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .all()
      .map((row) => [row.normalizedUrl, row.id]),
  );
}

/** Which of the URLs are already saved (for marking them before a batch save). */
export function lookupMany(db: Db, userId: string, urls: string[]): BookmarkLookupManyResponse {
  const saved = savedByNormalizedUrl(db, userId, urls);
  return {
    matches: urls.flatMap((url) => {
      const bookmarkId = saved.get(normalizeUrl(url));
      return bookmarkId ? [{ url, bookmarkId }] : [];
    }),
  };
}

/**
 * Saves many bookmarks in one transaction (e.g. all tabs of a window, ADR 0031): shared tags,
 * collections and optionally a new collection; repeated and already saved addresses are skipped
 * unless `skipDuplicates` is false. Metadata is fetched in the background as for single saves.
 */
export function createBookmarksBatch(
  db: Db,
  userId: string,
  body: BatchRequest,
): CreateBookmarksBatchResponse {
  return db.transaction((tx) => {
    const saved = body.skipDuplicates
      ? savedByNormalizedUrl(
          tx,
          userId,
          body.items.map((item) => item.url),
        )
      : new Map<string, string>();
    const seen = new Set<string>();
    const fresh = body.items.filter((item) => {
      const key = normalizeUrl(item.url);
      if (body.skipDuplicates && (saved.has(key) || seen.has(key))) return false;
      seen.add(key);
      return true;
    });

    let collectionId: string | null = null;
    if (body.newCollectionName) {
      const last = tx
        .select({ max: sql<number | null>`max(${collections.sortOrder})` })
        .from(collections)
        .where(and(eq(collections.userId, userId), isNull(collections.parentId)))
        .get();
      collectionId = tx
        .insert(collections)
        .values({ userId, name: body.newCollectionName, sortOrder: (last?.max ?? -1) + 1 })
        .returning({ id: collections.id })
        .get().id;
    }
    const collectionIds = [...(body.collectionIds ?? []), ...(collectionId ? [collectionId] : [])];

    const createdIds = fresh.map((item) => {
      const created = tx
        .insert(bookmarks)
        .values({
          userId,
          url: item.url,
          normalizedUrl: normalizeUrl(item.url),
          title: item.title ?? '',
          status: body.status ?? 'active',
          source: body.source ?? 'api',
          metadataState: 'pending',
        })
        .returning({ id: bookmarks.id })
        .get();
      if (body.tags && body.tags.length > 0) setBookmarkTags(tx, userId, created.id, body.tags);
      if (collectionIds.length > 0) setBookmarkCollections(tx, userId, created.id, collectionIds);
      enqueueJob(
        tx,
        FETCH_METADATA,
        { bookmarkId: created.id, applyRules: true },
        { dedupeKey: `${FETCH_METADATA}:${created.id}`, maxAttempts: 3 },
      );
      return created.id;
    });
    return { createdIds, skipped: body.items.length - fresh.length, collectionId };
  });
}
