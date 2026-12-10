import {
  and,
  collections,
  eq,
  feedSubscriptionItems,
  feedSubscriptions,
  inArray,
  sql,
  users,
  type Db,
  type DbExecutor,
} from '@hort/db';
import type { CreateSubscription, Subscription, UpdateSubscription } from '@hort/shared';
import { archivesOnSave, enqueueArchive } from '../archive/service.js';
import { createBookmarksBatch, chunks } from './helpers.js';
import { AppError } from '../errors.js';
import { safeFetch, UrlNotAllowedError } from '../fetch/safe-fetch.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
import { findFeedLink, NotAFeedError, parseFeed, type ParsedFeed } from './parse.js';

/** About hourly (ADR 0094). */
export const CHECK_EVERY_MS = 60 * 60 * 1000;
/** A new subscription starts with the newest few entries, not the whole archive of the feed. */
export const FIRST_ENTRIES = 5;
/** At most this many new entries are saved per check (a flood is cut, the rest marked seen). */
const PER_CHECK = 50;
const MAX_FEED_BYTES = 5 * 1024 * 1024;
const ACCEPT =
  'application/rss+xml, application/atom+xml, application/rdf+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.1';

type Row = typeof feedSubscriptions.$inferSelect;

export interface FetchDeps {
  isAllowedAddress?: ((address: string) => boolean) | undefined;
}

export function toApi(row: Row): Subscription {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    collectionId: row.collectionId,
    tags: row.tags,
    enabled: row.enabled,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    lastOk: row.lastOk ?? null,
    lastError: row.lastError ?? null,
    savedCount: row.savedCount,
  };
}

export function listSubscriptions(db: DbExecutor, userId: string): Subscription[] {
  return db
    .select()
    .from(feedSubscriptions)
    .where(eq(feedSubscriptions.userId, userId))
    .orderBy(feedSubscriptions.title, feedSubscriptions.url)
    .all()
    .map(toApi);
}

function own(db: DbExecutor, userId: string, id: string): Row {
  const row = db
    .select()
    .from(feedSubscriptions)
    .where(and(eq(feedSubscriptions.id, id), eq(feedSubscriptions.userId, userId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Subscription not found');
  return row;
}

function assertCollection(db: DbExecutor, userId: string, collectionId: string | null | undefined) {
  if (!collectionId) return;
  const found = db
    .select({ id: collections.id, smart: collections.isSmart })
    .from(collections)
    .where(and(eq(collections.id, collectionId), eq(collections.userId, userId)))
    .get();
  if (!found || found.smart) {
    throw new AppError('VALIDATION_FAILED', 'Unknown collection', [
      { path: ['collectionId'], code: 'invalid_value' },
    ]);
  }
}

/** Fetches and parses a feed (SSRF guard, size limit); conditional when etag/date are known. */
async function fetchFeed(
  deps: FetchDeps,
  url: string,
  conditional: { etag: string | null; lastModified: string | null } = {
    etag: null,
    lastModified: null,
  },
  discover = false,
): Promise<
  | { notModified: true }
  | {
      notModified: false;
      feed: ParsedFeed;
      etag: string | null;
      lastModified: string | null;
      /** The feed's own address when `url` was a web page that points to it. */
      url: string;
    }
> {
  const response = await safeFetch(url, {
    maxBytes: MAX_FEED_BYTES,
    timeoutMs: 20_000,
    accept: ACCEPT,
    allowErrorStatus: true,
    headers: {
      ...(conditional.etag ? { 'if-none-match': conditional.etag } : {}),
      ...(conditional.lastModified ? { 'if-modified-since': conditional.lastModified } : {}),
    },
    ...(deps.isAllowedAddress ? { isAllowedAddress: deps.isAllowedAddress } : {}),
  });
  if (response.status === 304) return { notModified: true };
  if (response.status >= 400) throw new Error(`The feed answered HTTP ${String(response.status)}`);
  const header = (name: string) => {
    const value = response.headers[name];
    return typeof value === 'string' ? value : null;
  };
  const text = response.body.toString('utf8');
  let feed: ParsedFeed;
  try {
    feed = parseFeed(text, response.url);
  } catch (error) {
    // A normal web page: follow the feed it names (once).
    const linked =
      discover && error instanceof NotAFeedError ? findFeedLink(text, response.url) : null;
    if (!linked) throw error;
    return fetchFeed(deps, linked, { etag: null, lastModified: null }, false);
  }
  return {
    notModified: false,
    feed,
    etag: header('etag'),
    lastModified: header('last-modified'),
    url,
  };
}

/** Why subscribing failed: a message, and a code the app translates at the address field. */
const describe = (error: unknown): { message: string; code: string } =>
  error instanceof UrlNotAllowedError
    ? {
        message: 'The address is in a private network; the administrator has not allowed that',
        code: 'private_address',
      }
    : error instanceof NotAFeedError
      ? { message: error.message, code: 'not_a_feed' }
      : { message: error instanceof Error ? error.message : String(error), code: 'unreachable' };

/** Subscribes after checking that the address really is a feed; saves its newest entries. */
export async function createSubscription(
  deps: FetchDeps & { db: Db; archiveAvailable: boolean },
  userId: string,
  body: CreateSubscription,
): Promise<Subscription> {
  const { db } = deps;
  assertCollection(db, userId, body.collectionId);
  const exists = db
    .select({ id: feedSubscriptions.id })
    .from(feedSubscriptions)
    .where(and(eq(feedSubscriptions.userId, userId), eq(feedSubscriptions.url, body.url)))
    .get();
  if (exists) {
    throw new AppError('VALIDATION_FAILED', 'You already follow this feed', [
      { path: ['url'], code: 'already_following' },
    ]);
  }
  let fetched;
  try {
    fetched = await fetchFeed(deps, body.url, { etag: null, lastModified: null }, true);
  } catch (error) {
    const { message, code } = describe(error);
    throw new AppError('VALIDATION_FAILED', message, [{ path: ['url'], code }]);
  }
  if (fetched.notModified) {
    throw new AppError('VALIDATION_FAILED', 'The feed sent no content', [
      { path: ['url'], code: 'unreachable' },
    ]);
  }
  // Found through a web page: the feed's own address is the one to check from now on.
  if (fetched.url !== body.url) {
    const followed = db
      .select({ id: feedSubscriptions.id })
      .from(feedSubscriptions)
      .where(and(eq(feedSubscriptions.userId, userId), eq(feedSubscriptions.url, fetched.url)))
      .get();
    if (followed) {
      throw new AppError('VALIDATION_FAILED', 'You already follow this feed', [
        { path: ['url'], code: 'already_following' },
      ]);
    }
  }
  const row = db
    .insert(feedSubscriptions)
    .values({
      userId,
      url: fetched.url,
      title: fetched.feed.title,
      collectionId: body.collectionId ?? null,
      tags: body.tags ?? [],
    })
    .returning()
    .get();
  applyEntries(deps, row, fetched.feed, fetched.etag, fetched.lastModified);
  return toApi(own(db, userId, row.id));
}

export function updateSubscription(db: Db, userId: string, id: string, body: UpdateSubscription) {
  own(db, userId, id);
  if (body.collectionId !== undefined) assertCollection(db, userId, body.collectionId);
  if (Object.keys(body).length > 0) {
    db.update(feedSubscriptions)
      .set(body)
      .where(and(eq(feedSubscriptions.id, id), eq(feedSubscriptions.userId, userId)))
      .run();
  }
  return toApi(own(db, userId, id));
}

/** Unsubscribing keeps the bookmarks already saved. */
export function deleteSubscription(db: Db, userId: string, id: string) {
  own(db, userId, id);
  db.delete(feedSubscriptions)
    .where(and(eq(feedSubscriptions.id, id), eq(feedSubscriptions.userId, userId)))
    .run();
}

/** Saves the unseen entries (only the newest few on the very first check) and remembers all. */
function applyEntries(
  deps: { db: Db; archiveAvailable: boolean },
  row: Row,
  feed: ParsedFeed,
  etag: string | null,
  lastModified: string | null,
): number {
  const { db } = deps;
  const keys = feed.entries.map((entry) => entry.key);
  const seen = new Set(
    chunks(keys).flatMap((part) =>
      db
        .select({ key: feedSubscriptionItems.itemKey })
        .from(feedSubscriptionItems)
        .where(
          and(
            eq(feedSubscriptionItems.subscriptionId, row.id),
            inArray(feedSubscriptionItems.itemKey, part),
          ),
        )
        .all()
        .map((item) => item.key),
    ),
  );
  const first = row.lastCheckedAt === null;
  const unseen = feed.entries.filter((entry) => !seen.has(entry.key));
  const toSave = unseen.slice(0, first ? FIRST_ENTRIES : PER_CHECK);
  const result =
    toSave.length > 0
      ? createBookmarksBatch(db, row.userId, {
          items: toSave.map((entry) => ({
            url: entry.url,
            ...(entry.title ? { title: entry.title } : {}),
          })),
          source: 'import',
          skipDuplicates: true,
          ...(row.tags.length > 0 ? { tags: row.tags } : {}),
          ...(row.collectionId ? { collectionIds: [row.collectionId] } : {}),
        })
      : { createdIds: [] as string[] };
  db.transaction((tx) => {
    for (const part of chunks(unseen.map((entry) => entry.key))) {
      tx.insert(feedSubscriptionItems)
        .values(part.map((itemKey) => ({ subscriptionId: row.id, itemKey })))
        .onConflictDoNothing()
        .run();
    }
    tx.update(feedSubscriptions)
      .set({
        title: feed.title || row.title,
        etag,
        lastModified,
        lastCheckedAt: new Date(),
        lastOk: true,
        lastError: null,
        savedCount: sql`${feedSubscriptions.savedCount} + ${result.createdIds.length}`,
      })
      .where(eq(feedSubscriptions.id, row.id))
      .run();
    if (result.createdIds.length > 0 && deps.archiveAvailable) {
      const owner = tx
        .select({ settings: users.settings })
        .from(users)
        .where(eq(users.id, row.userId))
        .get();
      if (owner && archivesOnSave(owner.settings)) {
        for (const id of result.createdIds) enqueueArchive(tx, id);
      }
    }
  });
  if (result.createdIds.length > 0) {
    emitBookmarkEvent(db, row.userId, 'bookmark.created', result.createdIds);
  }
  return result.createdIds.length;
}

/** One check of a subscription: fetch (conditionally), save new entries, record the result. */
export async function checkSubscription(
  deps: FetchDeps & { db: Db; archiveAvailable: boolean },
  id: string,
): Promise<{ ok: true; saved: number } | { ok: false; error: string }> {
  const { db } = deps;
  const row = db.select().from(feedSubscriptions).where(eq(feedSubscriptions.id, id)).get();
  if (!row) return { ok: false, error: 'Subscription not found' };
  try {
    const fetched = await fetchFeed(deps, row.url, {
      etag: row.etag,
      lastModified: row.lastModified,
    });
    if (fetched.notModified) {
      db.update(feedSubscriptions)
        .set({ lastCheckedAt: new Date(), lastOk: true, lastError: null })
        .where(eq(feedSubscriptions.id, id))
        .run();
      return { ok: true, saved: 0 };
    }
    return {
      ok: true,
      saved: applyEntries(deps, row, fetched.feed, fetched.etag, fetched.lastModified),
    };
  } catch (error) {
    const { message } = describe(error);
    db.update(feedSubscriptions)
      .set({ lastCheckedAt: new Date(), lastOk: false, lastError: message })
      .where(eq(feedSubscriptions.id, id))
      .run();
    return { ok: false, error: message };
  }
}

/** Enabled subscriptions whose last check is an hour ago (or never happened). */
export function dueSubscriptions(db: Db, now = new Date()): string[] {
  return db
    .select({ id: feedSubscriptions.id, last: feedSubscriptions.lastCheckedAt })
    .from(feedSubscriptions)
    .where(eq(feedSubscriptions.enabled, true))
    .all()
    .filter((row) => !row.last || now.getTime() - row.last.getTime() >= CHECK_EVERY_MS)
    .map((row) => row.id);
}
