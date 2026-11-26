import {
  and,
  asc,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  dashboardItems,
  desc,
  eq,
  inArray,
  ne,
  sql,
  type BookmarkRow,
  type Db,
} from '@hort/db';
import {
  BOOKMARK_NOTE_MAX,
  DUPLICATE_GROUPS_MAX,
  type DuplicateListResponse,
  type MergeResponse,
} from '@hort/shared';
import { AppError } from '../errors.js';
import { loadRelations, type BookmarkRelations } from './relations.js';
import { toApiBookmark } from './serialize.js';

/** Separates the notes of merged bookmarks. */
export const NOTE_SEPARATOR = '\n\n---\n\n';
const READ_ORDER = { unread: 0, reading: 1, read: 2 } as const;

/**
 * Which bookmark of a group to keep: the one in the cockpit, then the active one, then the one
 * with the most tags, collections and a note; the oldest wins ties. Pure, for the suggestion.
 */
export function suggestKeep(
  items: { row: BookmarkRow; relations: BookmarkRelations | undefined }[],
): string {
  const score = ({ row, relations }: (typeof items)[number]) =>
    (relations?.cockpitPlacements.length ?? 0) * 1000 +
    (row.status === 'active' ? 100 : 0) +
    (relations?.tags.length ?? 0) +
    (relations?.collections.length ?? 0) +
    (row.note.trim() === '' ? 0 : 5);
  const sorted = [...items].sort(
    (a, b) => score(b) - score(a) || a.row.createdAt.getTime() - b.row.createdAt.getTime(),
  );
  return sorted[0]?.row.id ?? '';
}

/** Bookmarks of the user that share an address (normalized), largest groups first; trash excluded. */
export function findDuplicates(db: Db, userId: string): DuplicateListResponse {
  const notTrashed = and(eq(bookmarks.userId, userId), ne(bookmarks.status, 'trashed'));
  const count = sql<number>`count(*)`;
  const groupRows = db
    .select({ normalizedUrl: bookmarks.normalizedUrl, n: count })
    .from(bookmarks)
    .where(notTrashed)
    .groupBy(bookmarks.normalizedUrl)
    .having(sql`count(*) > 1`)
    .orderBy(desc(count), asc(bookmarks.normalizedUrl))
    .all();
  const shown = groupRows.slice(0, DUPLICATE_GROUPS_MAX).map((group) => group.normalizedUrl);
  if (shown.length === 0) return { groups: [], totalGroups: 0 };

  const rows = db
    .select()
    .from(bookmarks)
    .where(and(notTrashed, inArray(bookmarks.normalizedUrl, shown)))
    .orderBy(asc(bookmarks.createdAt), asc(bookmarks.id))
    .all();
  const relations = loadRelations(
    db,
    userId,
    rows.map((row) => row.id),
  );
  const groups = shown.map((normalizedUrl) => {
    const items = rows
      .filter((row) => row.normalizedUrl === normalizedUrl)
      .map((row) => ({ row, relations: relations.get(row.id) }));
    return {
      normalizedUrl,
      suggestedKeepId: suggestKeep(items),
      items: items.map(({ row, relations: rel }) => toApiBookmark(row, rel)),
    };
  });
  return { groups, totalGroups: groupRows.length };
}

/** The notes of all bookmarks, without empty ones and repeats, while they fit the limit. */
export function mergeNotes(notes: string[]): string {
  const parts: string[] = [];
  for (const note of notes) {
    const trimmed = note.trim();
    if (trimmed === '' || parts.includes(trimmed)) continue;
    const next = [...parts, trimmed].join(NOTE_SEPARATOR);
    if (next.length > BOOKMARK_NOTE_MAX) continue;
    parts.push(trimmed);
  }
  return parts.join(NOTE_SEPARATOR);
}

/**
 * Merges bookmarks into `keepId` (ADR 0028): the kept bookmark gets the union of tags,
 * collections and cockpit places, all notes, missing title/description/images, the summed open
 * count and the oldest save date. The others move to the trash (restorable, with their own data).
 */
export function mergeBookmarks(
  db: Db,
  userId: string,
  keepId: string,
  mergeIds: string[],
  now = new Date(),
): MergeResponse {
  const row = db.transaction((tx) => {
    const all = tx
      .select()
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.userId, userId),
          inArray(bookmarks.id, [keepId, ...mergeIds]),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .orderBy(asc(bookmarks.createdAt))
      .all();
    const keep = all.find((item) => item.id === keepId);
    const others = all.filter((item) => item.id !== keepId);
    if (!keep || others.length !== mergeIds.length) {
      throw new AppError('NOT_FOUND', 'Bookmark not found');
    }
    const otherIds = others.map((item) => item.id);
    const firstFilled = (pick: (item: BookmarkRow) => string) =>
      [keep, ...others].map(pick).find((value) => value.trim() !== '') ?? '';
    const firstSet = <T>(pick: (item: BookmarkRow) => T | null) =>
      [keep, ...others].map(pick).find((value) => value !== null) ?? null;
    const lastOpened = [keep, ...others]
      .map((item) => item.lastOpenedAt)
      .filter((value): value is Date => value !== null)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    const readState = [keep, ...others]
      .map((item) => item.readState)
      .sort((a, b) => READ_ORDER[b] - READ_ORDER[a])[0];

    tx.update(bookmarks)
      .set({
        title: firstFilled((item) => item.title),
        description: firstFilled((item) => item.description),
        note: mergeNotes([keep, ...others].map((item) => item.note)),
        faviconAssetId: firstSet((item) => item.faviconAssetId),
        previewImageAssetId: firstSet((item) => item.previewImageAssetId),
        status: [keep, ...others].some((item) => item.status === 'active') ? 'active' : 'catalog',
        readState: readState ?? keep.readState,
        pinned: [keep, ...others].some((item) => item.pinned),
        openCount: [keep, ...others].reduce((sum, item) => sum + item.openCount, 0),
        lastOpenedAt: lastOpened ?? null,
        createdAt: new Date(Math.min(...all.map((item) => item.createdAt.getTime()))),
        updatedAt: now,
      })
      .where(eq(bookmarks.id, keep.id))
      .run();

    // Tags and collections: the union; links the kept bookmark already has stay as they are.
    const tagLinks = tx
      .select()
      .from(bookmarkTags)
      .where(inArray(bookmarkTags.bookmarkId, otherIds))
      .all();
    if (tagLinks.length > 0) {
      tx.insert(bookmarkTags)
        .values(tagLinks.map((link) => ({ ...link, bookmarkId: keep.id })))
        .onConflictDoNothing()
        .run();
    }
    const collectionLinks = tx
      .select()
      .from(bookmarkCollections)
      .where(inArray(bookmarkCollections.bookmarkId, otherIds))
      .all();
    if (collectionLinks.length > 0) {
      tx.insert(bookmarkCollections)
        .values(collectionLinks.map((link) => ({ ...link, bookmarkId: keep.id })))
        .onConflictDoNothing()
        .run();
    }

    // Cockpit: the kept bookmark takes over the places; where it already is, the copy goes.
    const keptGroups = new Set(
      tx
        .select({ groupId: dashboardItems.groupId })
        .from(dashboardItems)
        .where(eq(dashboardItems.bookmarkId, keep.id))
        .all()
        .map((item) => item.groupId),
    );
    const placed = tx
      .select()
      .from(dashboardItems)
      .where(inArray(dashboardItems.bookmarkId, otherIds))
      .orderBy(asc(dashboardItems.sortOrder))
      .all();
    for (const item of placed) {
      if (keptGroups.has(item.groupId)) {
        tx.delete(dashboardItems).where(eq(dashboardItems.id, item.id)).run();
      } else {
        tx.update(dashboardItems)
          .set({ bookmarkId: keep.id })
          .where(eq(dashboardItems.id, item.id))
          .run();
        keptGroups.add(item.groupId);
      }
    }

    tx.update(bookmarks)
      .set({ status: 'trashed', trashedAt: now, updatedAt: now })
      .where(inArray(bookmarks.id, otherIds))
      .run();

    return tx.select().from(bookmarks).where(eq(bookmarks.id, keep.id)).get();
  });
  if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
  return {
    bookmark: toApiBookmark(row, loadRelations(db, userId, [row.id]).get(row.id)),
    merged: mergeIds.length,
  };
}
