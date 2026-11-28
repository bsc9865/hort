import {
  and,
  asc,
  bookmarks,
  eq,
  isNull,
  linkChecks,
  lte,
  max,
  ne,
  or,
  sql,
  users,
  type Db,
} from '@hort/db';
import type { LinkCheckSummary } from '@hort/shared';
import type { LinkChecker } from './checker.js';
import { maybeQueueWayback } from '../wayback/service.js';
import { classify, nextCheckAt, type CheckOutcome } from './classify.js';

/** Bookmarks checked per database round trip of a batch. */
export const BATCH_SIZE = 50;
/** Hosts checked at the same time. */
export const HOST_CONCURRENCY = 4;
/** Pause between two requests to the same host. */
export const HOST_SPACING_MS = 2000;

interface Due {
  id: string;
  url: string;
}

/** Links whose check is due: never checked first, then the longest overdue; trash excluded. */
export function dueBookmarks(db: Db, now: Date, limit: number, userId?: string): Due[] {
  return db
    .select({ id: bookmarks.id, url: bookmarks.url })
    .from(bookmarks)
    .innerJoin(users, eq(users.id, bookmarks.userId))
    .leftJoin(linkChecks, eq(linkChecks.bookmarkId, bookmarks.id))
    .where(
      and(
        ne(bookmarks.status, 'trashed'),
        // Notes and uploads have no web address (ADR 0060).
        eq(bookmarks.type, 'link'),
        userId ? eq(bookmarks.userId, userId) : undefined,
        // Users who turned the checker off (JSON false is 0; missing means on).
        sql`coalesce(json_extract(${users.settings}, '$.linkCheckEnabled'), 1) <> 0`,
        or(isNull(linkChecks.bookmarkId), lte(linkChecks.nextCheckAt, now)),
      ),
    )
    .orderBy(sql`coalesce(${linkChecks.nextCheckAt}, 0)`, asc(bookmarks.id))
    .limit(limit)
    .all();
}

/**
 * Stores the outcome of a check. Skipped when the bookmark's address changed while the request
 * was running (the old result would be wrong) or the bookmark is gone.
 */
export function recordOutcome(
  db: Db,
  bookmarkId: string,
  url: string,
  outcome: CheckOutcome,
  now = new Date(),
): void {
  db.transaction((tx) => {
    const current = tx
      .select({ url: bookmarks.url })
      .from(bookmarks)
      .where(eq(bookmarks.id, bookmarkId))
      .get();
    if (current?.url !== url) return;
    const previous = tx
      .select({ failures: linkChecks.failures })
      .from(linkChecks)
      .where(eq(linkChecks.bookmarkId, bookmarkId))
      .get();
    const result = classify(outcome, url, previous?.failures ?? 0);
    const values = {
      ...result,
      checkedAt: now,
      nextCheckAt: nextCheckAt(result.state, now),
      // A link that works again forgets its Wayback lookup (ADR 0061).
      ...(result.state === 'broken' ? {} : { waybackUrl: null, waybackCheckedAt: null }),
    };
    tx.insert(linkChecks)
      .values({ bookmarkId, ...values })
      .onConflictDoUpdate({ target: linkChecks.bookmarkId, set: values })
      .run();
    if (result.state === 'broken') maybeQueueWayback(tx, bookmarkId);
  });
}

/** Checks one bookmark now and stores the result. */
export async function checkBookmark(
  db: Db,
  checker: LinkChecker,
  bookmark: Due,
  signal?: AbortSignal,
): Promise<void> {
  const outcome = await checker.check(bookmark.url, signal);
  recordOutcome(db, bookmark.id, bookmark.url, outcome);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    // Stored URLs are validated; a broken one still gets checked (and fails) on its own.
    return url;
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

export interface RunOptions {
  db: Db;
  checker: LinkChecker;
  /** Stop starting new batches after this long. */
  budgetMs: number;
  signal?: AbortSignal;
  spacingMs?: number;
  concurrency?: number;
  now?: () => Date;
}

/**
 * Checks due links in batches until none are due or the time budget is used up. Up to
 * `concurrency` hosts are checked in parallel; requests to the same host run one after another
 * with `spacingMs` in between, so no site gets more than one request at a time from Hort.
 * Returns how many links were checked.
 */
export async function runDueChecks(options: RunOptions): Promise<number> {
  const {
    db,
    checker,
    budgetMs,
    signal,
    spacingMs = HOST_SPACING_MS,
    concurrency = HOST_CONCURRENCY,
    now = () => new Date(),
  } = options;
  const started = Date.now();
  let checked = 0;
  while (!signal?.aborted && Date.now() - started < budgetMs) {
    const due = dueBookmarks(db, now(), BATCH_SIZE);
    if (due.length === 0) break;
    const byHost = new Map<string, Due[]>();
    for (const item of due) {
      const host = hostOf(item.url);
      byHost.set(host, [...(byHost.get(host) ?? []), item]);
    }
    const hosts = [...byHost.values()];
    const workers = Array.from({ length: Math.min(concurrency, hosts.length) }, async () => {
      for (let items = hosts.shift(); items; items = hosts.shift()) {
        for (const [index, item] of items.entries()) {
          if (signal?.aborted) return;
          if (index > 0) await sleep(spacingMs, signal);
          await checkBookmark(db, checker, item, signal);
          checked += 1;
        }
      }
    });
    await Promise.all(workers);
  }
  return checked;
}

/** Makes all of a user's bookmarks due now; returns how many will be checked. */
export function scheduleAll(db: Db, userId: string, now = new Date()): number {
  db.update(linkChecks)
    .set({ nextCheckAt: now })
    .where(
      sql`${linkChecks.bookmarkId} in (select ${bookmarks.id} from ${bookmarks} where ${bookmarks.userId} = ${userId})`,
    )
    .run();
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.userId, userId),
          ne(bookmarks.status, 'trashed'),
          eq(bookmarks.type, 'link'),
        ),
      )
      .get()?.n ?? 0
  );
}

/** Counts per state for the user's bookmarks (trash excluded). */
export function summarize(
  db: Db,
  userId: string,
): Pick<LinkCheckSummary, 'counts' | 'lastCheckedAt'> {
  const rows = db
    .select({ state: linkChecks.state, n: sql<number>`count(*)`, last: max(linkChecks.checkedAt) })
    .from(bookmarks)
    .leftJoin(linkChecks, eq(linkChecks.bookmarkId, bookmarks.id))
    .where(and(eq(bookmarks.userId, userId), ne(bookmarks.status, 'trashed')))
    .groupBy(linkChecks.state)
    .all();
  const counts = { ok: 0, redirect: 0, broken: 0, failing: 0, blocked: 0, unchecked: 0 };
  let last: Date | null = null;
  for (const row of rows) {
    counts[row.state ?? 'unchecked'] = row.n;
    if (row.last && (!last || row.last > last)) last = row.last;
  }
  return { counts, lastCheckedAt: last?.toISOString() ?? null };
}
