import {
  and,
  auditLog,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  collections,
  dashboardItems,
  eq,
  inArray,
  isNull,
  lt,
  notInArray,
  sql,
  tags,
  type Db,
  type DbExecutor,
} from '@hort/db';
import {
  auditSnapshotSchema,
  TAG_AUDIT_ACTIONS,
  tagKey,
  UNDO_RETENTION_DAYS,
  type AuditSnapshot,
  type BulkAction,
  type BulkResponse,
} from '@hort/shared';
import { AppError } from '../errors.js';
import { smartListError } from './collections.js';
import { resolveTagIds } from './tags.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Stays well below SQLite's bound-parameter limit. */
const CHUNK = 500;

export function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

interface Row {
  id: string;
  status: 'active' | 'catalog' | 'trashed';
  trashedAt: Date | null;
}

/** The user's bookmarks among `ids` (unknown and foreign ids are dropped silently). */
function ownBookmarks(db: DbExecutor, userId: string, ids: string[]): Row[] {
  return chunks(ids).flatMap((part) =>
    db
      .select({ id: bookmarks.id, status: bookmarks.status, trashedAt: bookmarks.trashedAt })
      .from(bookmarks)
      .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.id, part)))
      .all(),
  );
}

/** The bookmarks an action changes; the others are left alone and not counted. */
function targets(rows: Row[], action: BulkAction): Row[] {
  switch (action.type) {
    case 'setStatus':
      return rows.filter((row) => row.status !== action.status);
    case 'trash':
      return rows.filter((row) => row.status !== 'trashed');
    case 'deleteForever':
      return rows.filter((row) => row.status === 'trashed');
    default:
      return rows;
  }
}

export function snapshotTags(db: DbExecutor, ids: string[]) {
  const byBookmark = new Map<string, NonNullable<AuditSnapshot[number]['tags']>>();
  for (const part of chunks(ids)) {
    for (const row of db
      .select()
      .from(bookmarkTags)
      .where(inArray(bookmarkTags.bookmarkId, part))
      .all()) {
      const list = byBookmark.get(row.bookmarkId) ?? [];
      list.push({
        tagId: row.tagId,
        origin: row.origin,
        confirmed: row.confirmed,
        createdAt: row.createdAt.getTime(),
      });
      byBookmark.set(row.bookmarkId, list);
    }
  }
  return byBookmark;
}

export function snapshotCollections(db: DbExecutor, ids: string[]) {
  const byBookmark = new Map<string, NonNullable<AuditSnapshot[number]['collections']>>();
  for (const part of chunks(ids)) {
    for (const row of db
      .select()
      .from(bookmarkCollections)
      .where(inArray(bookmarkCollections.bookmarkId, part))
      .all()) {
      const list = byBookmark.get(row.bookmarkId) ?? [];
      list.push({
        collectionId: row.collectionId,
        sortOrder: row.sortOrder,
        createdAt: row.createdAt.getTime(),
      });
      byBookmark.set(row.bookmarkId, list);
    }
  }
  return byBookmark;
}

/** What has to be stored to undo the action: only the parts it changes. */
function takeSnapshot(db: DbExecutor, rows: Row[], action: BulkAction): AuditSnapshot {
  const ids = rows.map((row) => row.id);
  switch (action.type) {
    case 'addTags':
    case 'removeTags':
    case 'setTags': {
      const byBookmark = snapshotTags(db, ids);
      return ids.map((id) => ({ id, tags: byBookmark.get(id) ?? [] }));
    }
    case 'move':
    case 'addToCollection': {
      const byBookmark = snapshotCollections(db, ids);
      return ids.map((id) => ({ id, collections: byBookmark.get(id) ?? [] }));
    }
    case 'setStatus':
    case 'trash':
      return rows.map((row) => ({
        id: row.id,
        status: row.status,
        trashedAt: row.trashedAt?.getTime() ?? null,
      }));
    case 'deleteForever':
      return [];
  }
}

function assertOwnCollection(db: DbExecutor, userId: string, collectionId: string) {
  const owned = db
    .select({ id: collections.id, isSmart: collections.isSmart })
    .from(collections)
    .where(and(eq(collections.id, collectionId), eq(collections.userId, userId)))
    .get();
  if (!owned) throw new AppError('VALIDATION_FAILED', 'Unknown collection');
  if (owned.isSmart) throw smartListError();
}

/** Adds bookmarks to the end of a collection; ones already in it keep their position. */
export function appendToCollection(db: DbExecutor, ids: string[], collectionId: string) {
  const present = new Set(
    chunks(ids).flatMap((part) =>
      db
        .select({ id: bookmarkCollections.bookmarkId })
        .from(bookmarkCollections)
        .where(
          and(
            eq(bookmarkCollections.collectionId, collectionId),
            inArray(bookmarkCollections.bookmarkId, part),
          ),
        )
        .all()
        .map((row) => row.id),
    ),
  );
  const missing = ids.filter((id) => !present.has(id));
  if (missing.length === 0) return;
  const last =
    db
      .select({ max: sql<number | null>`max(${bookmarkCollections.sortOrder})` })
      .from(bookmarkCollections)
      .where(eq(bookmarkCollections.collectionId, collectionId))
      .get()?.max ?? -1;
  for (const part of chunks(missing)) {
    const offset = missing.indexOf(part[0] ?? '');
    db.insert(bookmarkCollections)
      .values(
        part.map((bookmarkId, index) => ({
          bookmarkId,
          collectionId,
          sortOrder: last + 1 + offset + index,
        })),
      )
      .run();
  }
}

function linkTags(db: DbExecutor, ids: string[], tagIds: string[]) {
  if (tagIds.length === 0) return;
  for (const part of chunks(ids)) {
    db.insert(bookmarkTags)
      .values(
        part.flatMap((bookmarkId) =>
          tagIds.map((tagId) => ({ bookmarkId, tagId, origin: 'user' as const, confirmed: true })),
        ),
      )
      // A tag the bookmark already has stays as it is.
      .onConflictDoNothing()
      .run();
  }
}

function touch(db: DbExecutor, ids: string[], now: Date) {
  for (const part of chunks(ids)) {
    db.update(bookmarks).set({ updatedAt: now }).where(inArray(bookmarks.id, part)).run();
  }
}

function apply(db: DbExecutor, userId: string, ids: string[], action: BulkAction, now: Date) {
  switch (action.type) {
    case 'addTags':
      linkTags(db, ids, resolveTagIds(db, userId, action.tags));
      touch(db, ids, now);
      return;
    case 'removeTags': {
      const keys = new Set(action.tags.map(tagKey));
      const tagIds = db
        .select({ id: tags.id, name: tags.name })
        .from(tags)
        .where(eq(tags.userId, userId))
        .all()
        .filter((tag) => keys.has(tagKey(tag.name)))
        .map((tag) => tag.id);
      if (tagIds.length > 0) {
        for (const part of chunks(ids)) {
          db.delete(bookmarkTags)
            .where(and(inArray(bookmarkTags.bookmarkId, part), inArray(bookmarkTags.tagId, tagIds)))
            .run();
        }
      }
      touch(db, ids, now);
      return;
    }
    case 'setTags': {
      const tagIds = resolveTagIds(db, userId, action.tags);
      for (const part of chunks(ids)) {
        db.delete(bookmarkTags)
          .where(
            and(
              inArray(bookmarkTags.bookmarkId, part),
              tagIds.length > 0 ? notInArray(bookmarkTags.tagId, tagIds) : undefined,
            ),
          )
          .run();
      }
      linkTags(db, ids, tagIds);
      touch(db, ids, now);
      return;
    }
    case 'move': {
      // The target collection was validated by runBulkAction.
      const target = action.collectionId;
      for (const part of chunks(ids)) {
        db.delete(bookmarkCollections)
          .where(
            and(
              inArray(bookmarkCollections.bookmarkId, part),
              target ? sql`${bookmarkCollections.collectionId} <> ${target}` : undefined,
            ),
          )
          .run();
      }
      if (target) appendToCollection(db, ids, target);
      touch(db, ids, now);
      return;
    }
    case 'addToCollection':
      appendToCollection(db, ids, action.collectionId);
      touch(db, ids, now);
      return;
    case 'setStatus':
      for (const part of chunks(ids)) {
        db.update(bookmarks)
          .set({ status: action.status, trashedAt: null, updatedAt: now })
          .where(inArray(bookmarks.id, part))
          .run();
      }
      return;
    case 'trash':
      for (const part of chunks(ids)) {
        db.update(bookmarks)
          .set({ status: 'trashed', trashedAt: now, updatedAt: now })
          .where(inArray(bookmarks.id, part))
          .run();
      }
      return;
    case 'deleteForever':
      // Tags, collection links and cockpit placements cascade; the search index follows.
      for (const part of chunks(ids)) {
        db.delete(bookmarks).where(inArray(bookmarks.id, part)).run();
      }
      return;
  }
}

/**
 * Applies one action to many bookmarks of a user in a single transaction and records the
 * previous state in the audit log, so the whole operation can be undone (ADR 0027).
 * Deleting for good is not recorded: there is nothing left to restore.
 */
export function runBulkAction(
  db: Db,
  userId: string,
  ids: string[],
  action: BulkAction,
  now = new Date(),
): BulkResponse & { affectedIds: string[] } {
  return db.transaction((tx) => {
    const rows = targets(ownBookmarks(tx, userId, ids), action);
    // Validate the target collection also when no bookmark matched.
    if ((action.type === 'move' && action.collectionId) || action.type === 'addToCollection') {
      assertOwnCollection(tx, userId, action.collectionId ?? '');
    }
    if (rows.length === 0) return { affected: 0, operationId: null, affectedIds: [] };
    const snapshot = takeSnapshot(tx, rows, action);
    const affectedIds = rows.map((row) => row.id);
    apply(tx, userId, affectedIds, action, now);
    if (action.type === 'deleteForever') {
      return { affected: rows.length, operationId: null, affectedIds };
    }
    const { type, ...params } = action;
    const entry = tx
      .insert(auditLog)
      .values({
        userId,
        action: type,
        params: JSON.stringify(params),
        snapshot: JSON.stringify(snapshot),
        affected: rows.length,
        createdAt: now,
      })
      .returning({ id: auditLog.id })
      .get();
    return { affected: rows.length, operationId: entry.id, affectedIds };
  });
}

/** Ids among `wanted` that still exist in `table` (deleted tags/collections are skipped). */
function existing(db: DbExecutor, table: typeof tags | typeof collections, wanted: string[]) {
  const unique = [...new Set(wanted)];
  return new Set(
    chunks(unique).flatMap((part) =>
      db
        .select({ id: table.id })
        .from(table)
        .where(inArray(table.id, part))
        .all()
        .map((row) => row.id),
    ),
  );
}

/**
 * Restores the bookmarks of a bulk operation to their recorded state. Bookmarks, tags and
 * collections deleted since are skipped; later edits to the restored fields are overwritten.
 * An operation can be undone once, within `UNDO_RETENTION_DAYS`.
 */
export function undoBulkAction(db: Db, userId: string, operationId: string, now = new Date()) {
  return db.transaction((tx) => {
    const entry = tx
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.id, operationId), eq(auditLog.userId, userId)))
      .get();
    if (
      !entry ||
      // Tag manager operations have their own undo (POST /tags/operations/{id}/undo).
      (TAG_AUDIT_ACTIONS as readonly string[]).includes(entry.action) ||
      now.getTime() - entry.createdAt.getTime() > UNDO_RETENTION_DAYS * DAY_MS
    ) {
      throw new AppError('NOT_FOUND', 'Operation not found');
    }
    if (entry.undoneAt) throw new AppError('CONFLICT', 'Operation was already undone');

    const snapshot = auditSnapshotSchema.parse(JSON.parse(entry.snapshot));
    const alive = new Set(
      ownBookmarks(
        tx,
        userId,
        snapshot.map((item) => item.id),
      ).map((row) => row.id),
    );
    const items = snapshot.filter((item) => alive.has(item.id));
    const liveTags = existing(
      tx,
      tags,
      items.flatMap((item) => (item.tags ?? []).map((tag) => tag.tagId)),
    );
    const liveCollections = existing(
      tx,
      collections,
      items.flatMap((item) => (item.collections ?? []).map((link) => link.collectionId)),
    );

    for (const item of items) {
      if (item.status) {
        tx.update(bookmarks)
          .set({
            status: item.status,
            trashedAt: item.trashedAt == null ? null : new Date(item.trashedAt),
            updatedAt: now,
          })
          .where(eq(bookmarks.id, item.id))
          .run();
      }
      if (item.tags) {
        tx.delete(bookmarkTags).where(eq(bookmarkTags.bookmarkId, item.id)).run();
        const rows = item.tags.filter((tag) => liveTags.has(tag.tagId));
        if (rows.length > 0) {
          tx.insert(bookmarkTags)
            .values(
              rows.map((tag) => ({
                bookmarkId: item.id,
                tagId: tag.tagId,
                origin: tag.origin,
                confirmed: tag.confirmed,
                createdAt: new Date(tag.createdAt),
              })),
            )
            .run();
        }
      }
      if (item.collections) {
        tx.delete(bookmarkCollections).where(eq(bookmarkCollections.bookmarkId, item.id)).run();
        const rows = item.collections.filter((link) => liveCollections.has(link.collectionId));
        if (rows.length > 0) {
          tx.insert(bookmarkCollections)
            .values(
              rows.map((link) => ({
                bookmarkId: item.id,
                collectionId: link.collectionId,
                sortOrder: link.sortOrder,
                createdAt: new Date(link.createdAt),
              })),
            )
            .run();
        }
      }
      // Rule runs (ADR 0045) also restore read state and pin and remove the cockpit links added.
      if (item.readState !== undefined || item.pinned !== undefined) {
        tx.update(bookmarks)
          .set({
            ...(item.readState === undefined ? {} : { readState: item.readState }),
            ...(item.pinned === undefined ? {} : { pinned: item.pinned }),
          })
          .where(eq(bookmarks.id, item.id))
          .run();
      }
      if (item.addedDashboardItems && item.addedDashboardItems.length > 0) {
        tx.delete(dashboardItems)
          .where(
            and(
              eq(dashboardItems.userId, userId),
              inArray(dashboardItems.id, item.addedDashboardItems),
            ),
          )
          .run();
      }
      if (!item.status) {
        tx.update(bookmarks).set({ updatedAt: now }).where(eq(bookmarks.id, item.id)).run();
      }
    }
    tx.update(auditLog)
      .set({ undoneAt: now })
      .where(and(eq(auditLog.id, entry.id), isNull(auditLog.undoneAt)))
      .run();
    return { restored: items.length, restoredIds: items.map((item) => item.id) };
  });
}

/** Deletes audit entries older than the undo window; returns how many were deleted. */
export function purgeExpiredAuditLog(db: DbExecutor, now = new Date()): number {
  return db
    .delete(auditLog)
    .where(lt(auditLog.createdAt, new Date(now.getTime() - UNDO_RETENTION_DAYS * DAY_MS)))
    .run().changes;
}
