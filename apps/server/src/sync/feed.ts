import {
  and,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  changeLog,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  eq,
  gt,
  inArray,
  ne,
  sql,
  syncPrunedThrough,
  tags,
  type Db,
} from '@hort/db';
import type { SyncChange, SyncChangesResponse, SyncEntity } from '@hort/shared';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';
import { AppError } from '../errors.js';
import { listing as collectionListing } from '../routes/collections.js';
import { toApiTag } from '../tags/manage.js';

interface Entry {
  seq: number;
  entity: SyncEntity;
  id: string;
  changedAt: Date;
}

/**
 * One page of a person's change feed (ADR 0086): what changed after `since`, each thing once
 * with its current state (null = deleted). A changed tag, collection, cockpit tab or group also
 * brings the bookmarks that show its name, so a client's copies of those stay right.
 */
export function readChanges(
  db: Db,
  userId: string,
  since: number,
  limit: number,
): SyncChangesResponse {
  if (since > 0 && since < syncPrunedThrough(db)) {
    throw new AppError('SYNC_RESYNC_REQUIRED', 'The change feed no longer reaches back that far');
  }
  const rows = db
    .select()
    .from(changeLog)
    .where(and(eq(changeLog.userId, userId), gt(changeLog.seq, since)))
    .orderBy(changeLog.seq)
    .limit(limit + 1)
    .all();
  const page: Entry[] = rows.slice(0, limit).map((row) => ({
    seq: row.seq,
    entity: row.entity,
    id: row.entityId,
    changedAt: row.changedAt,
  }));
  const entries = withAffectedBookmarks(db, userId, page);
  return {
    changes: resolve(db, userId, entries),
    cursor: page.at(-1)?.seq ?? since,
    hasMore: rows.length > limit,
  };
}

/** Adds the bookmarks whose details show a changed tag's, collection's, tab's or group's name. */
function withAffectedBookmarks(db: Db, userId: string, page: Entry[]): Entry[] {
  const listed = new Set(page.filter((e) => e.entity === 'bookmark').map((e) => e.id));
  const extra = new Map<string, Entry>();
  let tree: ReturnType<typeof loadCollectionTree> | undefined;
  const add = (source: Entry, ids: string[]) => {
    for (const id of ids) {
      if (listed.has(id) || extra.has(id)) continue;
      extra.set(id, { seq: source.seq, entity: 'bookmark', id, changedAt: source.changedAt });
    }
  };
  for (const entry of page) {
    switch (entry.entity) {
      case 'tag':
        add(
          entry,
          db
            .select({ id: bookmarkTags.bookmarkId })
            .from(bookmarkTags)
            .where(eq(bookmarkTags.tagId, entry.id))
            .all()
            .map((r) => r.id),
        );
        break;
      case 'collection': {
        tree ??= loadCollectionTree(db, userId);
        const ids = tree.descendants(entry.id);
        add(
          entry,
          db
            .selectDistinct({ id: bookmarkCollections.bookmarkId })
            .from(bookmarkCollections)
            .where(inArray(bookmarkCollections.collectionId, ids))
            .all()
            .map((r) => r.id),
        );
        break;
      }
      case 'dashboardTab':
      case 'dashboardGroup':
        add(
          entry,
          db
            .selectDistinct({ id: dashboardItems.bookmarkId })
            .from(dashboardItems)
            .innerJoin(dashboardGroups, eq(dashboardGroups.id, dashboardItems.groupId))
            .where(
              entry.entity === 'dashboardTab'
                ? eq(dashboardGroups.tabId, entry.id)
                : eq(dashboardGroups.id, entry.id),
            )
            .all()
            .map((r) => r.id),
        );
        break;
      default:
        break;
    }
  }
  if (extra.size === 0) return page;
  return [...page, ...extra.values()].sort((a, b) => a.seq - b.seq);
}

const idsOf = (entries: Entry[], entity: SyncEntity) =>
  entries.filter((e) => e.entity === entity).map((e) => e.id);

/** Current state of each entry, loaded per kind (no N+1). */
function resolve(db: Db, userId: string, entries: Entry[]): SyncChange[] {
  const data = new Map<string, unknown>();
  const key = (entity: SyncEntity, id: string) => `${entity}:${id}`;

  const bookmarkIds = idsOf(entries, 'bookmark');
  if (bookmarkIds.length > 0) {
    const rows = db
      .select()
      .from(bookmarks)
      .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.id, bookmarkIds)))
      .all();
    const relations = loadRelations(
      db,
      userId,
      rows.map((r) => r.id),
    );
    for (const row of rows)
      data.set(key('bookmark', row.id), toApiBookmark(row, relations.get(row.id)));
  }

  const tagIds = idsOf(entries, 'tag');
  if (tagIds.length > 0) {
    const rows = db
      .select({
        id: tags.id,
        name: tags.name,
        parentId: tags.parentId,
        color: tags.color,
        count: sql<number>`count(${bookmarks.id})`,
      })
      .from(tags)
      .leftJoin(bookmarkTags, eq(bookmarkTags.tagId, tags.id))
      .leftJoin(
        bookmarks,
        and(eq(bookmarks.id, bookmarkTags.bookmarkId), ne(bookmarks.status, 'trashed')),
      )
      .where(and(eq(tags.userId, userId), inArray(tags.id, tagIds)))
      .groupBy(tags.id)
      .all();
    for (const row of rows) data.set(key('tag', row.id), toApiTag(row, row.count));
  }

  if (idsOf(entries, 'collection').length > 0) {
    for (const summary of collectionListing(db, userId))
      data.set(key('collection', summary.id), summary);
  }

  const tabIds = idsOf(entries, 'dashboardTab');
  if (tabIds.length > 0) {
    const rows = db
      .select()
      .from(dashboardTabs)
      .where(and(eq(dashboardTabs.userId, userId), inArray(dashboardTabs.id, tabIds)))
      .all();
    for (const row of rows) {
      data.set(key('dashboardTab', row.id), {
        id: row.id,
        name: row.name,
        color: row.color,
        columns: row.columns,
        sortOrder: row.sortOrder,
      });
    }
  }

  const groupIds = idsOf(entries, 'dashboardGroup');
  if (groupIds.length > 0) {
    const rows = db
      .select()
      .from(dashboardGroups)
      .where(and(eq(dashboardGroups.userId, userId), inArray(dashboardGroups.id, groupIds)))
      .all();
    for (const row of rows) {
      data.set(key('dashboardGroup', row.id), {
        id: row.id,
        tabId: row.tabId,
        name: row.name,
        color: row.color,
        column: row.column,
        sortOrder: row.sortOrder,
        sortMode: row.sortMode,
      });
    }
  }

  const itemIds = idsOf(entries, 'dashboardItem');
  if (itemIds.length > 0) {
    const rows = db
      .select()
      .from(dashboardItems)
      .where(and(eq(dashboardItems.userId, userId), inArray(dashboardItems.id, itemIds)))
      .all();
    for (const row of rows) {
      data.set(key('dashboardItem', row.id), {
        id: row.id,
        groupId: row.groupId,
        bookmarkId: row.bookmarkId,
        color: row.color,
        sortOrder: row.sortOrder,
      });
    }
  }

  return entries.map(
    (entry) =>
      ({
        seq: entry.seq,
        entity: entry.entity,
        id: entry.id,
        changedAt: entry.changedAt.toISOString(),
        data: data.get(key(entry.entity, entry.id)) ?? null,
      }) as SyncChange,
  );
}
