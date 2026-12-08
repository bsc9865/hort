import {
  and,
  asc,
  bookmarkCollections,
  collections,
  eq,
  inArray,
  sql,
  type DbExecutor,
} from '@hort/db';
import { AppError } from '../errors.js';

export interface CollectionNode {
  id: string;
  parentId: string | null;
  name: string;
  color: string | null;
  icon: string | null;
  sortOrder: number;
  /** Saved search of a smart list (ADR 0044), null for normal collections. */
  smartQuery: string | null;
}

/** All collections of a user with child lists, in display order (sort order, then name). */
export function loadCollectionTree(db: DbExecutor, userId: string) {
  const rows: CollectionNode[] = db
    .select({
      id: collections.id,
      parentId: collections.parentId,
      name: collections.name,
      color: collections.color,
      icon: collections.icon,
      sortOrder: collections.sortOrder,
      smartQuery: collections.smartQuery,
    })
    .from(collections)
    .where(eq(collections.userId, userId))
    .orderBy(asc(collections.sortOrder), asc(collections.name), asc(collections.id))
    .all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const children = new Map<string | null, CollectionNode[]>();
  for (const row of rows) {
    // A parent that no longer exists (corrupt data) puts the node at the top level.
    const parent = row.parentId && byId.has(row.parentId) ? row.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(row);
    children.set(parent, list);
  }

  /** The collection and all collections below it (cycle-safe). */
  const descendants = (id: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    const stack = [id];
    while (stack.length > 0) {
      const current = stack.pop() ?? '';
      if (seen.has(current)) continue;
      seen.add(current);
      out.push(current);
      for (const child of children.get(current) ?? []) stack.push(child.id);
    }
    return out;
  };

  /** Depth-first order with full paths ("Work / Tools"). */
  const ordered = (): (CollectionNode & { path: string })[] => {
    const out: (CollectionNode & { path: string })[] = [];
    const seen = new Set<string>();
    const walk = (parent: string | null, prefix: string) => {
      for (const node of children.get(parent) ?? []) {
        if (seen.has(node.id)) continue;
        seen.add(node.id);
        const path = prefix ? `${prefix} / ${node.name}` : node.name;
        out.push({ ...node, path });
        walk(node.id, path);
      }
    };
    walk(null, '');
    return out;
  };

  return { byId, children, descendants, ordered };
}

/** Smart lists show search results; bookmarks cannot be put into them (ADR 0044). */
export const smartListError = () =>
  new AppError('VALIDATION_FAILED', 'Smart lists show search results and cannot hold bookmarks');

/**
 * Replaces the collections of a bookmark. Every id must be one of the user's collections.
 * Kept links keep their position; new ones go to the end of their collection.
 */
export function setBookmarkCollections(
  db: DbExecutor,
  userId: string,
  bookmarkId: string,
  collectionIds: string[],
): void {
  if (collectionIds.length > 0) {
    const owned = db
      .select({ id: collections.id, isSmart: collections.isSmart })
      .from(collections)
      .where(and(eq(collections.userId, userId), inArray(collections.id, collectionIds)))
      .all();
    if (owned.length !== collectionIds.length) {
      throw new AppError('VALIDATION_FAILED', 'Unknown collection');
    }
    if (owned.some((row) => row.isSmart)) throw smartListError();
  }
  const current = db
    .select({ collectionId: bookmarkCollections.collectionId })
    .from(bookmarkCollections)
    .where(eq(bookmarkCollections.bookmarkId, bookmarkId))
    .all()
    .map((row) => row.collectionId);
  const remove = current.filter((id) => !collectionIds.includes(id));
  if (remove.length > 0) {
    db.delete(bookmarkCollections)
      .where(
        and(
          eq(bookmarkCollections.bookmarkId, bookmarkId),
          inArray(bookmarkCollections.collectionId, remove),
        ),
      )
      .run();
  }
  for (const collectionId of collectionIds.filter((id) => !current.includes(id))) {
    const last = db
      .select({ max: sql<number | null>`max(${bookmarkCollections.sortOrder})` })
      .from(bookmarkCollections)
      .where(eq(bookmarkCollections.collectionId, collectionId))
      .get();
    db.insert(bookmarkCollections)
      .values({ bookmarkId, collectionId, sortOrder: (last?.max ?? -1) + 1 })
      .run();
  }
}
