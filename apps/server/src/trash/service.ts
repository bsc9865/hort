import { and, bookmarks, eq, inArray, lt, users, type DbExecutor } from '@hort/db';
import { parseUserSettings } from '@hort/shared';

const DAY_MS = 24 * 60 * 60 * 1000;
const DELETE_CHUNK = 500;

/**
 * Deletes bookmarks for good. Tags, collection links and cockpit placements go with them
 * (foreign keys cascade); the search index follows via triggers.
 */
function deleteByIds(db: DbExecutor, ids: string[]): number {
  let deleted = 0;
  for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
    deleted += db
      .delete(bookmarks)
      .where(inArray(bookmarks.id, ids.slice(i, i + DELETE_CHUNK)))
      .run().changes;
  }
  return deleted;
}

/** Deletes one trashed bookmark of the user; false if it does not exist or is not in the trash. */
export function deleteTrashedBookmark(db: DbExecutor, userId: string, id: string): boolean {
  const result = db
    .delete(bookmarks)
    .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, userId), eq(bookmarks.status, 'trashed')))
    .run();
  return result.changes > 0;
}

/** Empties the user's trash; returns how many bookmarks were deleted. */
export function emptyTrash(db: DbExecutor, userId: string): number {
  return db
    .delete(bookmarks)
    .where(and(eq(bookmarks.userId, userId), eq(bookmarks.status, 'trashed')))
    .run().changes;
}

/**
 * Deletes trashed bookmarks older than each user's retention setting (0 = keep forever).
 * Returns the number of deleted bookmarks.
 */
export function purgeExpiredTrash(
  db: DbExecutor,
  now = new Date(),
  /** Called with each user's bookmarks right before they are deleted (webhooks). */
  beforeDelete?: (userId: string, ids: string[]) => void,
): number {
  const accounts = db.select({ id: users.id, settings: users.settings }).from(users).all();
  let deleted = 0;
  for (const account of accounts) {
    const { trashRetentionDays } = parseUserSettings(account.settings);
    if (trashRetentionDays === 0) continue;
    const cutoff = new Date(now.getTime() - trashRetentionDays * DAY_MS);
    const ids = db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.userId, account.id),
          eq(bookmarks.status, 'trashed'),
          lt(bookmarks.trashedAt, cutoff),
        ),
      )
      .all()
      .map((row) => row.id);
    if (ids.length > 0) beforeDelete?.(account.id, ids);
    deleted += deleteByIds(db, ids);
  }
  return deleted;
}
