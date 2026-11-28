import { createHash } from 'node:crypto';
import {
  and,
  bookmarks,
  eq,
  inArray,
  lte,
  pageWatches,
  type Db,
  type DbExecutor,
  type PageWatchRow,
} from '@hort/db';
import {
  diffParagraphs,
  WATCH_INTERVAL_DAYS,
  type PageChanges,
  type PageWatch,
} from '@hort/shared';
import { FetchFailedError, UrlNotAllowedError, type SafeResponse } from '../fetch/safe-fetch.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
import { pageParagraphs } from './extract.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** After a failed check, try again sooner than a week. */
const RETRY_MS = DAY_MS;
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

/** Loads a page for change detection (SSRF-protected `safeFetch` in production). */
export type PageFetcher = (url: string, signal?: AbortSignal) => Promise<SafeResponse>;

export function toApiWatch(row: PageWatchRow): PageWatch {
  return {
    checkedAt: row.checkedAt?.toISOString() ?? null,
    changedAt: row.changedAt?.toISOString() ?? null,
    unseen: row.changedAt !== null && (row.seenAt === null || row.seenAt < row.changedAt),
    lastError: row.lastError,
  };
}

export function loadWatches(db: DbExecutor, bookmarkIds: string[]): Map<string, PageWatch> {
  if (bookmarkIds.length === 0) return new Map();
  return new Map(
    db
      .select()
      .from(pageWatches)
      .where(inArray(pageWatches.bookmarkId, bookmarkIds))
      .all()
      .map((row) => [row.bookmarkId, toApiWatch(row)]),
  );
}

/** Starts (due right away, for the baseline) or stops watching; returns whether it changed. */
export function setWatch(db: DbExecutor, userId: string, bookmarkId: string, on: boolean): boolean {
  const type = db
    .select({ type: bookmarks.type })
    .from(bookmarks)
    .where(eq(bookmarks.id, bookmarkId))
    .get()?.type;
  // Only web pages can change (notes and uploads have no address, ADR 0060).
  if (on && type !== 'link') return false;
  const existing = db
    .select()
    .from(pageWatches)
    .where(eq(pageWatches.bookmarkId, bookmarkId))
    .get();
  if (on && !existing) {
    db.insert(pageWatches).values({ bookmarkId, userId, dueAt: new Date() }).run();
    return true;
  }
  if (!on && existing) {
    db.delete(pageWatches).where(eq(pageWatches.bookmarkId, bookmarkId)).run();
    return true;
  }
  return false;
}

const hashOf = (paragraphs: string[]) =>
  createHash('sha256').update(paragraphs.join('\n')).digest('hex').slice(0, 32);

function errorText(error: unknown): string {
  if (error instanceof FetchFailedError) {
    return error.status ? `HTTP ${String(error.status)}` : error.kind;
  }
  if (error instanceof UrlNotAllowedError) return 'URL not allowed';
  return error instanceof Error ? error.message : String(error);
}

export type CheckOutcome = 'baseline' | 'unchanged' | 'changed' | 'failed' | 'skipped';

/**
 * Fetches the page once and compares its main text with the last version. A change keeps the
 * previous paragraphs for the diff, marks it unseen and fires `bookmark.changed` webhooks.
 */
export async function checkWatch(
  db: Db,
  bookmarkId: string,
  fetchPage: PageFetcher,
  now = new Date(),
  signal?: AbortSignal,
): Promise<CheckOutcome> {
  const watch = db.select().from(pageWatches).where(eq(pageWatches.bookmarkId, bookmarkId)).get();
  const bookmark = db.select().from(bookmarks).where(eq(bookmarks.id, bookmarkId)).get();
  if (!watch || !bookmark || bookmark.status === 'trashed' || bookmark.type !== 'link') {
    if (watch) {
      db.update(pageWatches)
        .set({ dueAt: new Date(now.getTime() + WATCH_INTERVAL_DAYS * DAY_MS) })
        .where(eq(pageWatches.bookmarkId, bookmarkId))
        .run();
    }
    return 'skipped';
  }
  let paragraphs: string[];
  try {
    const page = await fetchPage(bookmark.url, signal);
    if (!page.contentType || !HTML_TYPES.has(page.contentType)) {
      throw new Error('Not a web page');
    }
    paragraphs = pageParagraphs(page.body.toString('utf8'));
    if (paragraphs.length === 0) throw new Error('No text found');
  } catch (error) {
    db.update(pageWatches)
      .set({ lastError: errorText(error), dueAt: new Date(now.getTime() + RETRY_MS) })
      .where(eq(pageWatches.bookmarkId, bookmarkId))
      .run();
    return 'failed';
  }
  const hash = hashOf(paragraphs);
  const next = new Date(now.getTime() + WATCH_INTERVAL_DAYS * DAY_MS);
  const base = { checkedAt: now, lastError: null, dueAt: next, textHash: hash, paragraphs };
  if (watch.textHash === null) {
    db.update(pageWatches).set(base).where(eq(pageWatches.bookmarkId, bookmarkId)).run();
    return 'baseline';
  }
  if (watch.textHash === hash) {
    db.update(pageWatches).set(base).where(eq(pageWatches.bookmarkId, bookmarkId)).run();
    return 'unchanged';
  }
  db.update(pageWatches)
    .set({ ...base, previousParagraphs: watch.paragraphs ?? [], changedAt: now })
    .where(eq(pageWatches.bookmarkId, bookmarkId))
    .run();
  emitBookmarkEvent(db, bookmark.userId, 'bookmark.changed', [bookmarkId]);
  return 'changed';
}

/** Checks due pages until the budget is used up; returns how many were checked. */
export async function runDueWatches(
  db: Db,
  fetchPage: PageFetcher,
  options: { budgetMs: number; signal?: AbortSignal; now?: () => Date },
): Promise<number> {
  const started = Date.now();
  const now = options.now ?? (() => new Date());
  let checked = 0;
  for (;;) {
    if (options.signal?.aborted || Date.now() - started > options.budgetMs) return checked;
    const due = db
      .select({ id: pageWatches.bookmarkId })
      .from(pageWatches)
      .where(lte(pageWatches.dueAt, now()))
      .orderBy(pageWatches.dueAt)
      .limit(20)
      .all();
    if (due.length === 0) return checked;
    for (const { id } of due) {
      if (options.signal?.aborted || Date.now() - started > options.budgetMs) return checked;
      await checkWatch(db, id, fetchPage, now(), options.signal);
      checked += 1;
    }
  }
}

/** The last change of a bookmark's page as a paragraph diff. */
export function pageChanges(db: Db, userId: string, bookmarkId: string): PageChanges {
  const row = db
    .select()
    .from(pageWatches)
    .where(and(eq(pageWatches.bookmarkId, bookmarkId), eq(pageWatches.userId, userId)))
    .get();
  if (!row) return { watch: null, diff: [] };
  const diff =
    row.changedAt && row.previousParagraphs && row.paragraphs
      ? diffParagraphs(row.previousParagraphs, row.paragraphs)
      : [];
  return { watch: toApiWatch(row), diff };
}

export function markChangesSeen(db: Db, userId: string, bookmarkId: string): void {
  db.update(pageWatches)
    .set({ seenAt: new Date() })
    .where(and(eq(pageWatches.bookmarkId, bookmarkId), eq(pageWatches.userId, userId)))
    .run();
}
