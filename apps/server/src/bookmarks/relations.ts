import {
  and,
  asc,
  bookmarkCollections,
  bookmarkTags,
  collections,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  eq,
  archives,
  inArray,
  linkChecks,
  readingProgress,
  snapshots,
  tags,
  type DbExecutor,
} from '@hort/db';
import type { ArchiveInfo, BookmarkSummary, LinkCheck, PageWatch } from '@hort/shared';
import { loadSummaries } from '../ai/answers.js';
import { openSuggestions } from '../ai/tags.js';
import { loadWatches } from '../watch/service.js';

export interface CockpitPlacement {
  tabId: string;
  tabName: string;
  groupId: string;
  groupName: string;
}

export interface BookmarkRelations {
  tags: string[];
  suggestedTags: string[];
  collectionPaths: string[];
  collections: { id: string; path: string }[];
  cockpitPlacements: CockpitPlacement[];
  linkCheck: LinkCheck | null;
  archive: ArchiveInfo | null;
  readProgress: number | null;
  watch: PageWatch | null;
  summary: BookmarkSummary | null;
}

export const NO_RELATIONS: BookmarkRelations = {
  tags: [],
  suggestedTags: [],
  collectionPaths: [],
  collections: [],
  cockpitPlacements: [],
  linkCheck: null,
  archive: null,
  readProgress: null,
  watch: null,
  summary: null,
};

/** Full path ("Work / Tools") for every collection of a user. */
export function collectionPaths(db: DbExecutor, userId: string): Map<string, string> {
  const rows = db
    .select({ id: collections.id, parentId: collections.parentId, name: collections.name })
    .from(collections)
    .where(eq(collections.userId, userId))
    .all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const paths = new Map<string, string>();
  const pathOf = (id: string, seen = new Set<string>()): string => {
    const cached = paths.get(id);
    if (cached !== undefined) return cached;
    const row = byId.get(id);
    if (!row) return '';
    // Guard against cycles from corrupted data.
    const parent =
      row.parentId && !seen.has(row.parentId) ? pathOf(row.parentId, seen.add(id)) : '';
    const path = parent ? `${parent} / ${row.name}` : row.name;
    paths.set(id, path);
    return path;
  };
  for (const row of rows) pathOf(row.id);
  return paths;
}

/** Tags, collection paths and cockpit placements for a page of bookmarks (no N+1). */
export function loadRelations(
  db: DbExecutor,
  userId: string,
  bookmarkIds: string[],
): Map<string, BookmarkRelations> {
  const result = new Map<string, BookmarkRelations>(
    bookmarkIds.map((id) => [
      id,
      {
        tags: [],
        suggestedTags: [],
        collectionPaths: [],
        collections: [],
        cockpitPlacements: [],
        linkCheck: null,
        archive: null,
        readProgress: null,
        watch: null,
        summary: null,
      },
    ]),
  );
  if (bookmarkIds.length === 0) return result;

  const tagRows = db
    .select({ bookmarkId: bookmarkTags.bookmarkId, name: tags.name })
    .from(bookmarkTags)
    .innerJoin(tags, eq(tags.id, bookmarkTags.tagId))
    .where(inArray(bookmarkTags.bookmarkId, bookmarkIds))
    .orderBy(asc(tags.name))
    .all();
  for (const row of tagRows) result.get(row.bookmarkId)?.tags.push(row.name);
  for (const [bookmarkId, names] of openSuggestions(db, bookmarkIds)) {
    const relations = result.get(bookmarkId);
    if (relations) relations.suggestedTags = names;
  }

  const collectionRows = db
    .select({
      bookmarkId: bookmarkCollections.bookmarkId,
      collectionId: bookmarkCollections.collectionId,
    })
    .from(bookmarkCollections)
    .where(inArray(bookmarkCollections.bookmarkId, bookmarkIds))
    .all();
  if (collectionRows.length > 0) {
    const paths = collectionPaths(db, userId);
    for (const row of collectionRows) {
      const path = paths.get(row.collectionId);
      if (path) result.get(row.bookmarkId)?.collections.push({ id: row.collectionId, path });
    }
    for (const relations of result.values()) {
      relations.collections.sort((a, b) => a.path.localeCompare(b.path));
      relations.collectionPaths = relations.collections.map((c) => c.path);
    }
  }

  const placements = db
    .select({
      bookmarkId: dashboardItems.bookmarkId,
      tabId: dashboardTabs.id,
      tabName: dashboardTabs.name,
      groupId: dashboardGroups.id,
      groupName: dashboardGroups.name,
    })
    .from(dashboardItems)
    .innerJoin(dashboardGroups, eq(dashboardGroups.id, dashboardItems.groupId))
    .innerJoin(dashboardTabs, eq(dashboardTabs.id, dashboardGroups.tabId))
    .where(inArray(dashboardItems.bookmarkId, bookmarkIds))
    .orderBy(
      asc(dashboardTabs.sortOrder),
      asc(dashboardGroups.column),
      asc(dashboardGroups.sortOrder),
    )
    .all();
  for (const { bookmarkId, ...placement } of placements) {
    result.get(bookmarkId)?.cockpitPlacements.push(placement);
  }

  const checks = db
    .select()
    .from(linkChecks)
    .where(inArray(linkChecks.bookmarkId, bookmarkIds))
    .all();
  for (const check of checks) {
    const relations = result.get(check.bookmarkId);
    if (!relations) continue;
    relations.linkCheck = {
      state: check.state,
      httpStatus: check.httpStatus,
      finalUrl: check.finalUrl,
      checkedAt: check.checkedAt.toISOString(),
      waybackUrl: check.waybackUrl,
    };
  }

  const archiveRows = db
    .select()
    .from(archives)
    .where(inArray(archives.bookmarkId, bookmarkIds))
    .all();
  const readable = new Set(
    db
      .select({ bookmarkId: snapshots.bookmarkId })
      .from(snapshots)
      .where(and(inArray(snapshots.bookmarkId, bookmarkIds), eq(snapshots.kind, 'readable')))
      .all()
      .map((row) => row.bookmarkId),
  );
  for (const row of archiveRows) {
    const relations = result.get(row.bookmarkId);
    if (!relations) continue;
    relations.archive = {
      readable: readable.has(row.bookmarkId),
      state: row.state,
      reason: row.reason,
      httpStatus: row.httpStatus,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      size: row.size,
    };
  }

  const progressRows = db
    .select()
    .from(readingProgress)
    .where(inArray(readingProgress.bookmarkId, bookmarkIds))
    .all();
  for (const row of progressRows) {
    const relations = result.get(row.bookmarkId);
    if (relations) relations.readProgress = row.progress;
  }
  for (const [bookmarkId, summary] of loadSummaries(db, bookmarkIds)) {
    const relations = result.get(bookmarkId);
    if (relations) relations.summary = summary;
  }
  for (const [bookmarkId, watch] of loadWatches(db, bookmarkIds)) {
    const relations = result.get(bookmarkId);
    if (relations) relations.watch = watch;
  }
  return result;
}
