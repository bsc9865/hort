import {
  and,
  archives,
  asc,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  collections,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  eq,
  highlights,
  pageWatches,
  summaries,
  snapshots,
  tags,
  users,
  type DbExecutor,
} from '@hort/db';
import { EXPORT_FORMAT, EXPORT_VERSION, type ExportBookmark, type ExportV1 } from '@hort/shared';
import { listRules, ruleActions } from '../rules/engine.js';

const iso = (date: Date) => date.toISOString();
const isoOrNull = (date: Date | null) => (date ? date.toISOString() : null);

function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row]);
  return map;
}

/** Everything a user owns, in the versioned export format (ids are the database ids). */
/** The optional `summary` field of an exported bookmark (ADR 0063). */
function summaryEntry(row: { text: string; model: string; createdAt: Date } | undefined) {
  return row
    ? { summary: { text: row.text, model: row.model, createdAt: row.createdAt.toISOString() } }
    : {};
}

export function buildExport(db: DbExecutor, userId: string, appVersion: string): ExportV1 {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) throw new Error(`User ${userId} not found`);

  const tagRows = db.select().from(tags).where(eq(tags.userId, userId)).orderBy(asc(tags.id)).all();
  const collectionRows = db
    .select()
    .from(collections)
    .where(eq(collections.userId, userId))
    .orderBy(asc(collections.sortOrder), asc(collections.id))
    .all();
  const bookmarkRows = db
    .select()
    .from(bookmarks)
    .where(eq(bookmarks.userId, userId))
    .orderBy(asc(bookmarks.id))
    .all();
  const tagLinks = groupBy(
    db
      .select({
        bookmarkId: bookmarkTags.bookmarkId,
        tagId: bookmarkTags.tagId,
        origin: bookmarkTags.origin,
        confirmed: bookmarkTags.confirmed,
      })
      .from(bookmarkTags)
      .innerJoin(bookmarks, eq(bookmarks.id, bookmarkTags.bookmarkId))
      .where(eq(bookmarks.userId, userId))
      .orderBy(asc(bookmarkTags.tagId))
      .all(),
    (row) => row.bookmarkId,
  );
  const collectionLinks = groupBy(
    db
      .select({
        bookmarkId: bookmarkCollections.bookmarkId,
        collectionId: bookmarkCollections.collectionId,
        sortOrder: bookmarkCollections.sortOrder,
      })
      .from(bookmarkCollections)
      .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
      .where(eq(bookmarks.userId, userId))
      .orderBy(asc(bookmarkCollections.collectionId))
      .all(),
    (row) => row.bookmarkId,
  );
  const tabRows = db
    .select()
    .from(dashboardTabs)
    .where(eq(dashboardTabs.userId, userId))
    .orderBy(asc(dashboardTabs.sortOrder), asc(dashboardTabs.id))
    .all();
  const groupsByTab = groupBy(
    db
      .select()
      .from(dashboardGroups)
      .where(eq(dashboardGroups.userId, userId))
      .orderBy(asc(dashboardGroups.column), asc(dashboardGroups.sortOrder), asc(dashboardGroups.id))
      .all(),
    (row) => row.tabId,
  );
  const itemsByGroup = groupBy(
    db
      .select()
      .from(dashboardItems)
      .where(eq(dashboardItems.userId, userId))
      .orderBy(asc(dashboardItems.sortOrder), asc(dashboardItems.id))
      .all(),
    (row) => row.groupId,
  );

  const archiveRows = new Map(
    db
      .select({
        bookmarkId: archives.bookmarkId,
        archivedAt: archives.archivedAt,
        finalUrl: archives.finalUrl,
        title: archives.title,
      })
      .from(archives)
      .innerJoin(bookmarks, eq(bookmarks.id, archives.bookmarkId))
      .where(and(eq(bookmarks.userId, userId), eq(archives.state, 'done')))
      .all()
      .map((row) => [row.bookmarkId, row]),
  );
  const snapshotsByBookmark = groupBy(
    db
      .select({
        bookmarkId: snapshots.bookmarkId,
        kind: snapshots.kind,
        mimeType: snapshots.mimeType,
        size: snapshots.size,
        contentHash: snapshots.contentHash,
      })
      .from(snapshots)
      .innerJoin(bookmarks, eq(bookmarks.id, snapshots.bookmarkId))
      .where(eq(bookmarks.userId, userId))
      .orderBy(asc(snapshots.kind))
      .all(),
    (row) => row.bookmarkId,
  );

  const watchedIds = new Set(
    db
      .select({ id: pageWatches.bookmarkId })
      .from(pageWatches)
      .where(eq(pageWatches.userId, userId))
      .all()
      .map((row) => row.id),
  );
  const summaryRows = new Map(
    db
      .select()
      .from(summaries)
      .innerJoin(bookmarks, eq(bookmarks.id, summaries.bookmarkId))
      .where(eq(bookmarks.userId, userId))
      .all()
      .map((row) => [row.summaries.bookmarkId, row.summaries]),
  );
  const exportBookmarks: ExportBookmark[] = bookmarkRows.map((b) => ({
    id: b.id,
    url: b.url,
    title: b.title,
    description: b.description,
    note: b.note,
    type: b.type,
    status: b.status,
    readState: b.readState,
    pinned: b.pinned,
    source: b.source,
    openCount: b.openCount,
    lastOpenedAt: isoOrNull(b.lastOpenedAt),
    remindAt: isoOrNull(b.remindAt),
    ...(watchedIds.has(b.id) ? { watched: true } : {}),
    ...summaryEntry(summaryRows.get(b.id)),
    ...(b.fileId && b.fileName
      ? {
          file: {
            name: b.fileName,
            mimeType: b.fileMime ?? 'application/octet-stream',
            size: b.fileSize ?? 0,
            contentHash: b.fileId,
            ...(b.fileColor ? { color: b.fileColor } : {}),
          },
        }
      : {}),
    trashedAt: isoOrNull(b.trashedAt),
    createdAt: iso(b.createdAt),
    updatedAt: iso(b.updatedAt),
    tags: (tagLinks.get(b.id) ?? []).map((t) => ({
      tagId: t.tagId,
      origin: t.origin,
      confirmed: t.confirmed,
    })),
    collections: (collectionLinks.get(b.id) ?? []).map((c) => ({
      collectionId: c.collectionId,
      sortOrder: c.sortOrder,
    })),
    ...(archiveRows.has(b.id)
      ? {
          archive: {
            archivedAt: isoOrNull(archiveRows.get(b.id)?.archivedAt ?? null),
            finalUrl: archiveRows.get(b.id)?.finalUrl ?? null,
            title: archiveRows.get(b.id)?.title ?? null,
            snapshots: (snapshotsByBookmark.get(b.id) ?? []).map(
              ({ bookmarkId: _, ...rest }) => rest,
            ),
          },
        }
      : {}),
  }));

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    app: { name: 'Hort', version: appVersion },
    account: { locale: user.locale, settings: user.settings },
    tags: tagRows.map((t) => ({
      id: t.id,
      parentId: t.parentId,
      name: t.name,
      color: t.color,
      createdAt: iso(t.createdAt),
    })),
    collections: collectionRows.map((c) => ({
      id: c.id,
      parentId: c.parentId,
      name: c.name,
      icon: c.icon,
      color: c.color,
      sortOrder: c.sortOrder,
      isSmart: c.isSmart,
      smartQuery: c.smartQuery,
      createdAt: iso(c.createdAt),
      updatedAt: iso(c.updatedAt),
    })),
    bookmarks: exportBookmarks,
    dashboard: {
      tabs: tabRows.map((tab) => ({
        id: tab.id,
        name: tab.name,
        color: tab.color,
        columns: tab.columns,
        sortOrder: tab.sortOrder,
        groups: (groupsByTab.get(tab.id) ?? []).map((group) => ({
          id: group.id,
          name: group.name,
          color: group.color,
          column: group.column,
          sortOrder: group.sortOrder,
          sortMode: group.sortMode,
          items: (itemsByGroup.get(group.id) ?? []).map((item) => ({
            bookmarkId: item.bookmarkId,
            color: item.color,
            sortOrder: item.sortOrder,
          })),
        })),
      })),
    },
    rules: listRules(db, userId).map((rule) => ({
      name: rule.name,
      query: rule.query,
      onSave: rule.onSave,
      onSchedule: rule.onSchedule,
      enabled: rule.enabled,
      actions: ruleActions(rule),
      createdAt: iso(rule.createdAt),
    })),
    highlights: db
      .select()
      .from(highlights)
      .where(eq(highlights.userId, userId))
      .orderBy(asc(highlights.bookmarkId), asc(highlights.position), asc(highlights.id))
      .all()
      .map((h) => ({
        bookmarkId: h.bookmarkId,
        text: h.text,
        prefix: h.prefix,
        suffix: h.suffix,
        position: h.position,
        color: h.color,
        note: h.note,
        createdAt: iso(h.createdAt),
        updatedAt: iso(h.updatedAt),
        ...(h.reviewDueAt
          ? {
              review: {
                dueAt: iso(h.reviewDueAt),
                intervalDays: h.reviewIntervalDays,
                ease: h.reviewEase,
                reps: h.reviewReps,
              },
            }
          : {}),
      })),
  };
}
