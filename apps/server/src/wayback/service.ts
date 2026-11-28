import {
  and,
  archives,
  bookmarks,
  eq,
  isNull,
  linkChecks,
  users,
  type Db,
  type DbExecutor,
} from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { parseUserSettings } from '@hort/shared';
import { z } from 'zod';
import { FetchFailedError, safeFetch, UrlNotAllowedError } from '../fetch/safe-fetch.js';
import type { Logger } from '../logger.js';

export const WAYBACK_LOOKUP = 'wayback-lookup';
/** Lookups queued at once when someone turns the setting on. */
const CATCH_UP_MAX = 500;

/** The Wayback Machine availability API answer we use. */
const answerSchema = z.object({
  archived_snapshots: z.object({
    closest: z
      .object({
        available: z.boolean(),
        url: z.string(),
        status: z.string().optional(),
      })
      .optional(),
  }),
});

/** A usable snapshot address (https, on web.archive.org), or null. */
export function snapshotUrl(json: unknown): string | null {
  const parsed = answerSchema.safeParse(json);
  const closest = parsed.success ? parsed.data.archived_snapshots.closest : undefined;
  if (!closest?.available || (closest.status && !/^2\d\d$/.test(closest.status))) return null;
  try {
    const url = new URL(closest.url);
    if (url.hostname !== 'web.archive.org') return null;
    url.protocol = 'https:';
    return url.toString();
  } catch {
    // Not a URL: no snapshot.
    return null;
  }
}

/**
 * Queues a lookup for a broken link (ADR 0061) when its owner opted in, it has no copy of its
 * own and it was not looked up during this broken period.
 */
export function maybeQueueWayback(db: DbExecutor, bookmarkId: string): boolean {
  const row = db
    .select({
      settings: users.settings,
      state: linkChecks.state,
      checkedAt: linkChecks.waybackCheckedAt,
      archive: archives.state,
    })
    .from(bookmarks)
    .innerJoin(users, eq(users.id, bookmarks.userId))
    .innerJoin(linkChecks, eq(linkChecks.bookmarkId, bookmarks.id))
    .leftJoin(archives, eq(archives.bookmarkId, bookmarks.id))
    .where(eq(bookmarks.id, bookmarkId))
    .get();
  if (
    row?.state !== 'broken' ||
    row.checkedAt !== null ||
    row.archive === 'done' ||
    !parseUserSettings(row.settings).waybackLookup
  ) {
    return false;
  }
  return (
    enqueueJob(
      db,
      WAYBACK_LOOKUP,
      { bookmarkId },
      { dedupeKey: `${WAYBACK_LOOKUP}:${bookmarkId}`, maxAttempts: 2, priority: -1 },
    ) !== null
  );
}

/** After turning the setting on: look up the person's broken links that have no copy. */
export function queueWaybackCatchUp(db: Db, userId: string): number {
  const ids = db
    .select({ id: bookmarks.id })
    .from(bookmarks)
    .innerJoin(linkChecks, eq(linkChecks.bookmarkId, bookmarks.id))
    .where(
      and(
        eq(bookmarks.userId, userId),
        eq(linkChecks.state, 'broken'),
        isNull(linkChecks.waybackCheckedAt),
      ),
    )
    .limit(CATCH_UP_MAX)
    .all();
  return ids.filter(({ id }) => maybeQueueWayback(db, id)).length;
}

/** Asks the Wayback Machine once for the snapshot closest to when the bookmark was saved. */
export function waybackLookupJob(deps: {
  db: Db;
  apiUrl: string;
  isAllowedAddress?: (address: string) => boolean;
  logger: Logger;
}) {
  return defineJob({
    type: WAYBACK_LOOKUP,
    payload: z.object({ bookmarkId: z.string() }),
    timeoutMs: 30_000,
    async handler({ bookmarkId }, { signal, isLastAttempt }) {
      const { db } = deps;
      const row = db
        .select({ url: bookmarks.url, createdAt: bookmarks.createdAt, state: linkChecks.state })
        .from(bookmarks)
        .innerJoin(linkChecks, eq(linkChecks.bookmarkId, bookmarks.id))
        .where(eq(bookmarks.id, bookmarkId))
        .get();
      if (row?.state !== 'broken') return;
      const api = new URL(deps.apiUrl);
      api.searchParams.set('url', row.url);
      api.searchParams.set(
        'timestamp',
        row.createdAt.toISOString().slice(0, 10).replaceAll('-', ''),
      );
      let found: string | null;
      try {
        const res = await safeFetch(api.toString(), {
          maxBytes: 64 * 1024,
          timeoutMs: 15_000,
          accept: 'application/json',
          signal,
          ...(deps.isAllowedAddress ? { isAllowedAddress: deps.isAllowedAddress } : {}),
        });
        found = snapshotUrl(JSON.parse(res.body.toString('utf8')));
      } catch (error) {
        const known =
          error instanceof FetchFailedError ||
          error instanceof UrlNotAllowedError ||
          error instanceof SyntaxError;
        if (!known || !isLastAttempt) throw error;
        // Give up for this broken period; the next one asks again.
        found = null;
      }
      db.update(linkChecks)
        .set({ waybackUrl: found, waybackCheckedAt: new Date() })
        .where(eq(linkChecks.bookmarkId, bookmarkId))
        .run();
      if (found) deps.logger.info('Found a Wayback Machine copy', { bookmarkId });
    },
  });
}
