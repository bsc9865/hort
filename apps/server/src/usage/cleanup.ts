import { and, bookmarks, bookmarkTags, eq, ne, sql, tags, type Db } from '@hort/db';
import { similarTagGroups, type CleanupSuggestions } from '@hort/shared';
import { findDuplicates } from '../bookmarks/duplicates.js';
import { listing } from '../routes/collections.js';
import { toApiTag } from '../tags/manage.js';

/**
 * Tidy-up proposals without AI (ADR 0056): tags that look alike, unused tags, empty collections
 * and the number of duplicate groups. Nothing is changed here; the UI applies them through the
 * usual (undoable) tag and collection endpoints.
 */
export function cleanupSuggestions(db: Db, userId: string): CleanupSuggestions {
  const rows = db
    .select({
      id: tags.id,
      name: tags.name,
      parentId: tags.parentId,
      color: tags.color,
      count: sql<number>`count(${bookmarks.id})`,
      links: sql<number>`count(${bookmarkTags.bookmarkId})`,
    })
    .from(tags)
    .leftJoin(bookmarkTags, eq(bookmarkTags.tagId, tags.id))
    .leftJoin(
      bookmarks,
      and(eq(bookmarks.id, bookmarkTags.bookmarkId), ne(bookmarks.status, 'trashed')),
    )
    .where(eq(tags.userId, userId))
    .groupBy(tags.id)
    .all();
  const parents = new Set(rows.map((row) => row.parentId).filter((id) => id !== null));
  const apiTags = rows.map((row) => ({ api: toApiTag(row, row.count), links: row.links }));
  const tagGroups = similarTagGroups(apiTags.map((entry) => entry.api));
  const grouped = new Set(tagGroups.flatMap((g) => [g.target.id, ...g.sources.map((s) => s.id)]));
  const unusedTags = apiTags
    .filter(
      (entry) => entry.links === 0 && !parents.has(entry.api.id) && !grouped.has(entry.api.id),
    )
    .map((entry) => entry.api)
    .sort((a, b) => a.name.localeCompare(b.name));

  const collections = listing(db, userId);
  const hasChildren = new Set(collections.map((c) => c.parentId).filter((id) => id !== null));
  const emptyCollections = collections.filter(
    (c) =>
      c.smartQuery === null &&
      c.bookmarkCount === 0 &&
      c.memberCount === 0 &&
      !hasChildren.has(c.id),
  );
  return {
    tagGroups,
    unusedTags,
    emptyCollections,
    duplicateGroups: findDuplicates(db, userId).totalGroups,
  };
}
