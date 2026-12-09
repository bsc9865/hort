import {
  and,
  archives,
  bookmarks,
  eq,
  isNull,
  ne,
  or,
  snapshots,
  sql,
  users,
  type Db,
  type DbExecutor,
} from '@hort/db';
import { enqueueJob, enqueueJobs } from '@hort/jobs';
import {
  parseUserSettings,
  type ArchiveReason,
  type ArchiveSummary,
  type SnapshotKind,
} from '@hort/shared';
import type { AssetStore } from '../assets/store.js';
import type { Logger } from '../logger.js';
import type { ArchiveBrowser } from './browser.js';
import { capturePage } from './capture.js';
import type { ArchiveFiles } from './files.js';
import { BlockedAddressError, resolveAllowed } from './proxy.js';

export const ARCHIVE_BOOKMARK = 'archive-bookmark';
/** Archiving after saving comes after metadata; the backlog after everything else. */
export const PRIORITY_ON_SAVE = -1;
export const PRIORITY_BACKLOG = -2;

export interface ArchiveDeps {
  db: Db;
  files: ArchiveFiles;
  /** Null when archiving is unavailable (turned off or no browser installed). */
  browser: ArchiveBrowser | null;
  assets: AssetStore;
  isAllowedAddress: (address: string) => boolean;
  logger: Logger;
}

/** The URL's host is on the user's "never archive" list (subdomains included). */
export function isExcluded(url: string, domains: string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return false;
  }
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function markPending(db: DbExecutor, bookmarkIds: string[]): void {
  for (let i = 0; i < bookmarkIds.length; i += 500) {
    const part = bookmarkIds.slice(i, i + 500);
    if (part.length === 0) continue;
    db.insert(archives)
      .values(part.map((bookmarkId) => ({ bookmarkId, state: 'pending' as const })))
      .onConflictDoUpdate({
        target: archives.bookmarkId,
        set: { state: 'pending', reason: null, httpStatus: null, updatedAt: new Date() },
      })
      .run();
  }
}

/** Queues archiving of one bookmark (deduplicated while queued). */
export function enqueueArchive(
  db: DbExecutor,
  bookmarkId: string,
  priority = PRIORITY_ON_SAVE,
): void {
  // Notes and uploads have no web page to archive (ADR 0060).
  const type = db
    .select({ type: bookmarks.type })
    .from(bookmarks)
    .where(eq(bookmarks.id, bookmarkId))
    .get()?.type;
  if (type !== 'link') return;
  markPending(db, [bookmarkId]);
  enqueueJob(
    db,
    ARCHIVE_BOOKMARK,
    { bookmarkId },
    { dedupeKey: `${ARCHIVE_BOOKMARK}:${bookmarkId}`, maxAttempts: 1, priority },
  );
}

/** Whether new bookmarks of this user are archived automatically. */
export function archivesOnSave(settings: unknown): boolean {
  return parseUserSettings(settings).archiveOnSave;
}

/** Queues every bookmark of the user without a finished archive; returns how many. */
export function scheduleBacklog(db: Db, userId: string): number {
  return db.transaction((tx) => {
    const ids = tx
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .leftJoin(archives, eq(archives.bookmarkId, bookmarks.id))
      .where(
        and(
          eq(bookmarks.userId, userId),
          ne(bookmarks.status, 'trashed'),
          or(isNull(archives.bookmarkId), eq(archives.state, 'failed')),
        ),
      )
      .all()
      .map((row) => row.id);
    markPending(tx, ids);
    enqueueJobs(
      tx,
      ARCHIVE_BOOKMARK,
      ids.map((bookmarkId) => ({
        payload: { bookmarkId },
        dedupeKey: `${ARCHIVE_BOOKMARK}:${bookmarkId}`,
      })),
      { maxAttempts: 1, priority: PRIORITY_BACKLOG },
    );
    return ids.length;
  });
}

function record(
  db: Db,
  bookmarkId: string,
  state: 'failed' | 'skipped',
  reason: ArchiveReason,
  httpStatus: number | null = null,
): void {
  db.update(archives)
    .set({ state, reason, httpStatus, updatedAt: new Date() })
    .where(eq(archives.bookmarkId, bookmarkId))
    .run();
}

/**
 * Captures a bookmark's page and stores its snapshots (ADR 0032). Failures and skips are
 * recorded on the archive row; the previous snapshots stay until a capture succeeds.
 */
export async function archiveBookmark(deps: ArchiveDeps, bookmarkId: string): Promise<void> {
  const { db, files, browser, logger } = deps;
  const row = db
    .select({
      url: bookmarks.url,
      status: bookmarks.status,
      previewImageAssetId: bookmarks.previewImageAssetId,
      settings: users.settings,
      locale: users.locale,
    })
    .from(bookmarks)
    .innerJoin(users, eq(users.id, bookmarks.userId))
    .where(eq(bookmarks.id, bookmarkId))
    .get();
  if (!row) return;
  if (row.status === 'trashed') {
    db.delete(archives)
      .where(and(eq(archives.bookmarkId, bookmarkId), eq(archives.state, 'pending')))
      .run();
    return;
  }
  // The row exists for bookmarks queued before; make sure it does for direct calls too.
  db.insert(archives).values({ bookmarkId, state: 'pending' }).onConflictDoNothing().run();
  const settings = parseUserSettings(row.settings);
  // The page as the person's browser showed it (ADR 0095): asked for explicitly, so the
  // exclusion list and the address check (the page itself is not fetched) do not apply.
  const providedHtml = files.takeIncoming(bookmarkId);
  if (providedHtml === null && isExcluded(row.url, settings.archiveExcludedDomains)) {
    record(db, bookmarkId, 'skipped', 'excluded');
    return;
  }
  if (providedHtml === null) {
    try {
      await resolveAllowed(new URL(row.url).hostname, deps.isAllowedAddress);
    } catch (error) {
      if (error instanceof BlockedAddressError) record(db, bookmarkId, 'skipped', 'blocked');
      else record(db, bookmarkId, 'failed', 'network');
      return;
    }
  }
  if (!browser) {
    record(db, bookmarkId, 'failed', 'browser');
    return;
  }

  let result;
  let blocked = new Set<string>();
  try {
    result = await browser.withContext(async (context) => {
      browser.takeBlocked();
      const captured = await capturePage(context, row.url, {
        pdf: settings.archivePdf,
        lang: row.locale,
        respectNoarchive: settings.archiveRespectNoarchive,
        ...(providedHtml === null ? {} : { providedHtml }),
      });
      blocked = browser.takeBlocked();
      return captured;
    });
  } catch (error) {
    logger.error('Archiving failed', {
      bookmarkId,
      error: error instanceof Error ? error.message : String(error),
    });
    record(db, bookmarkId, 'failed', 'browser');
    return;
  }
  if (result.kind === 'noarchive') {
    record(db, bookmarkId, 'skipped', 'noarchive');
    return;
  }
  if (result.kind === 'failed') {
    // The page (or a redirect) pointed to an address the SSRF policy forbids.
    const refused =
      blocked.size > 0 &&
      (result.reason === 'network' ||
        (result.reason === 'http_error' && result.httpStatus === 403));
    if (refused) record(db, bookmarkId, 'skipped', 'blocked');
    else record(db, bookmarkId, 'failed', result.reason, result.httpStatus);
    return;
  }

  const stored: {
    kind: SnapshotKind;
    mimeType: string;
    data: Buffer;
    ext: string;
    text: string | null;
  }[] = [
    {
      kind: 'html',
      mimeType: 'text/html',
      data: Buffer.from(result.html),
      ext: 'html',
      text: result.text,
    },
    {
      kind: 'screenshot',
      mimeType: 'image/jpeg',
      data: result.screenshot,
      ext: 'jpg',
      text: null,
    },
  ];
  if (result.readable) {
    stored.push({
      kind: 'readable',
      mimeType: 'text/html',
      data: Buffer.from(result.readable.html),
      ext: 'html',
      text: result.readable.text,
    });
  }
  if (result.pdf) {
    stored.push({
      kind: 'pdf',
      mimeType: 'application/pdf',
      data: result.pdf,
      ext: 'pdf',
      text: null,
    });
  }
  const written = stored.map((item) => ({ ...item, ...files.write(item.data, item.ext) }));
  const size = written.reduce((sum, item) => sum + item.size, 0);
  const preview = row.previewImageAssetId
    ? null
    : deps.assets.save(result.screenshot, 'image/jpeg').id;
  const now = new Date();

  db.transaction((tx) => {
    // The address may have changed while the page was loading: then this capture is stale.
    const current = tx
      .select({ url: bookmarks.url, preview: bookmarks.previewImageAssetId })
      .from(bookmarks)
      .where(eq(bookmarks.id, bookmarkId))
      .get();
    if (current?.url !== row.url) return;
    tx.delete(snapshots).where(eq(snapshots.bookmarkId, bookmarkId)).run();
    tx.insert(snapshots)
      .values(
        written.map((item) => ({
          bookmarkId,
          kind: item.kind,
          file: item.file,
          mimeType: item.mimeType,
          size: item.size,
          contentHash: item.contentHash,
          text: item.text,
          createdAt: now,
        })),
      )
      .run();
    tx.update(archives)
      .set({
        state: 'done',
        reason: null,
        httpStatus: result.status,
        finalUrl: result.finalUrl,
        title: result.readable?.title ?? null,
        size,
        archivedAt: now,
        updatedAt: now,
      })
      .where(eq(archives.bookmarkId, bookmarkId))
      .run();
    if (preview && !current.preview) {
      tx.update(bookmarks)
        .set({ previewImageAssetId: preview })
        .where(eq(bookmarks.id, bookmarkId))
        .run();
    }
  });
}

/** Archive counts and space used for the user's bookmarks (trash excluded). */
export function summarizeArchive(db: Db, userId: string): Omit<ArchiveSummary, 'available'> {
  const rows = db
    .select({
      state: archives.state,
      n: sql<number>`count(*)`,
      bytes: sql<number>`coalesce(sum(${archives.size}), 0)`,
    })
    .from(bookmarks)
    .leftJoin(archives, eq(archives.bookmarkId, bookmarks.id))
    .where(and(eq(bookmarks.userId, userId), ne(bookmarks.status, 'trashed')))
    .groupBy(archives.state)
    .all();
  const counts = { done: 0, pending: 0, failed: 0, skipped: 0, none: 0 };
  let bytes = 0;
  for (const row of rows) {
    counts[row.state ?? 'none'] = row.n;
    bytes += row.bytes;
  }
  return { counts, bytes };
}

/** Removes archive files no snapshot refers to any more; returns how many. */
export function sweepArchiveFiles(db: Db, files: ArchiveFiles): number {
  const referenced = new Set(
    db
      .selectDistinct({ file: snapshots.file })
      .from(snapshots)
      .all()
      .map((row) => row.file),
  );
  return files.sweep(referenced);
}

/** A snapshot of one of the user's bookmarks. */
export function findOwnSnapshot(db: Db, userId: string, snapshotId: string) {
  return db
    .select({
      file: snapshots.file,
      mimeType: snapshots.mimeType,
      size: snapshots.size,
      kind: snapshots.kind,
    })
    .from(snapshots)
    .innerJoin(bookmarks, eq(bookmarks.id, snapshots.bookmarkId))
    .where(and(eq(snapshots.id, snapshotId), eq(bookmarks.userId, userId)))
    .get();
}
