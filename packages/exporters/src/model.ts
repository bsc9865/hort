import type { ExportBookmark, ExportCollection, ExportV1 } from '@hort/shared';

/** Bookmarks that appear in human-facing formats (the trash only lives in the JSON export). */
export function visibleBookmarks(data: ExportV1): ExportBookmark[] {
  return data.bookmarks.filter((b) => b.status !== 'trashed');
}

/** Has a web address (notes and uploads use internal `hort:` addresses, ADR 0060). */
export function isWebLink(bookmark: ExportBookmark): boolean {
  return /^https?:\/\//i.test(bookmark.url);
}

export interface CollectionNode {
  collection: ExportCollection;
  path: string[];
  children: CollectionNode[];
}

const bySortOrder = (a: ExportCollection, b: ExportCollection) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

/** Collection tree in display order (cycles and dangling parents become roots). */
export function collectionTree(data: ExportV1): CollectionNode[] {
  const ids = new Set(data.collections.map((c) => c.id));
  const children = new Map<string | null, ExportCollection[]>();
  for (const c of data.collections) {
    const parent = c.parentId && ids.has(c.parentId) && c.parentId !== c.id ? c.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), c]);
  }
  const seen = new Set<string>();
  const build = (parent: string | null, path: string[]): CollectionNode[] =>
    (children.get(parent) ?? [])
      .sort(bySortOrder)
      .filter((c) => !seen.has(c.id) && Boolean(seen.add(c.id)))
      .map((c) => ({
        collection: c,
        path: [...path, c.name],
        children: build(c.id, [...path, c.name]),
      }));
  return build(null, []);
}

/** "Work / Tools" for every collection id. */
export function collectionPaths(data: ExportV1): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  const walk = (nodes: CollectionNode[]) => {
    for (const node of nodes) {
      paths.set(node.collection.id, node.path);
      walk(node.children);
    }
  };
  walk(collectionTree(data));
  return paths;
}

export function tagNames(data: ExportV1): Map<string, string> {
  return new Map(data.tags.map((t) => [t.id, t.name]));
}

/** Bookmarks per collection id, in each collection's own order. */
export function bookmarksByCollection(bookmarks: ExportBookmark[]): Map<string, ExportBookmark[]> {
  const map = new Map<string, { bookmark: ExportBookmark; sortOrder: number }[]>();
  for (const bookmark of bookmarks) {
    for (const link of bookmark.collections) {
      map.set(link.collectionId, [
        ...(map.get(link.collectionId) ?? []),
        { bookmark, sortOrder: link.sortOrder },
      ]);
    }
  }
  return new Map(
    [...map].map(([id, list]) => [
      id,
      list
        .sort(
          (a, b) =>
            a.sortOrder - b.sortOrder || a.bookmark.createdAt.localeCompare(b.bookmark.createdAt),
        )
        .map((entry) => entry.bookmark),
    ]),
  );
}
