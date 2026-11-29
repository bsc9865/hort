import {
  and,
  asc,
  bookmarkCollections,
  bookmarks,
  collections,
  eq,
  floccusIds,
  inArray,
  ne,
  sql,
  type Db,
  type DbExecutor,
} from '@hort/db';
import { enqueueJob } from '@hort/jobs';
import { COLLECTION_NAME_MAX, normalizeUrl } from '@hort/shared';
import { FETCH_METADATA } from '../bookmarks/fetch-metadata-job.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { AppError } from '../errors.js';
import type { XbelNode } from './xbel.js';

type IdRow = typeof floccusIds.$inferSelect;
const isWeb = (url: string) => /^https?:\/\//i.test(url);
/** Uploads removing more than this share of the known items (and more than 20) are refused. */
const MAX_REMOVED_SHARE = 0.5;

function idRows(db: DbExecutor, userId: string): IdRow[] {
  return db.select().from(floccusIds).where(eq(floccusIds.userId, userId)).all();
}

/** Stable XBEL ids: an existing one, or the next free number. */
function idAllocator(db: DbExecutor, userId: string) {
  const rows = idRows(db, userId);
  const key = (kind: string, collectionId: string | null, bookmarkId: string | null) =>
    `${kind}\0${collectionId ?? ''}\0${bookmarkId ?? ''}`;
  const byKey = new Map(
    rows.map((row) => [key(row.kind, row.collectionId, row.bookmarkId), row.num]),
  );
  let highest = rows.reduce((max, row) => Math.max(max, row.num), 0);
  return {
    get highest() {
      return highest;
    },
    id(kind: 'folder' | 'placement', collectionId: string | null, bookmarkId: string | null) {
      const existing = byKey.get(key(kind, collectionId, bookmarkId));
      if (existing !== undefined) return existing;
      highest += 1;
      db.insert(floccusIds).values({ userId, num: highest, kind, collectionId, bookmarkId }).run();
      byKey.set(key(kind, collectionId, bookmarkId), highest);
      return highest;
    },
  };
}

/**
 * The library as Floccus sees it (ADR 0069): collections (no smart lists) as folders, web
 * bookmarks (library and catalog) in each of their collections, the others at the top.
 */
export function buildTree(db: Db, userId: string): { nodes: XbelNode[]; highestId: number } {
  return db.transaction((tx) => {
    const ids = idAllocator(tx, userId);
    const tree = loadCollectionTree(tx, userId);
    const rows = tx
      .select({ id: bookmarks.id, url: bookmarks.url, title: bookmarks.title })
      .from(bookmarks)
      .where(and(eq(bookmarks.userId, userId), ne(bookmarks.status, 'trashed')))
      .orderBy(asc(bookmarks.createdAt))
      .all()
      .filter((row) => isWeb(row.url));
    const byId = new Map(rows.map((row) => [row.id, row]));
    const links = tx
      .select({
        bookmarkId: bookmarkCollections.bookmarkId,
        collectionId: bookmarkCollections.collectionId,
      })
      .from(bookmarkCollections)
      .innerJoin(collections, eq(collections.id, bookmarkCollections.collectionId))
      .where(eq(collections.userId, userId))
      .orderBy(asc(bookmarkCollections.sortOrder))
      .all();
    const inCollection = new Map<string, string[]>();
    const placed = new Set<string>();
    for (const link of links) {
      if (!byId.has(link.bookmarkId)) continue;
      inCollection.set(link.collectionId, [
        ...(inCollection.get(link.collectionId) ?? []),
        link.bookmarkId,
      ]);
      placed.add(link.bookmarkId);
    }
    const bookmarkNode = (collectionId: string | null, id: string): XbelNode => {
      const row = byId.get(id);
      return {
        kind: 'bookmark',
        id: ids.id('placement', collectionId, id),
        // Untitled bookmarks show their address.
        title: row ? (row.title !== '' ? row.title : row.url) : '',
        url: row?.url ?? '',
      };
    };
    const folders = (parent: string | null): XbelNode[] =>
      (tree.children.get(parent) ?? [])
        .filter((node) => node.smartQuery === null)
        .map((node) => ({
          kind: 'folder' as const,
          id: ids.id('folder', node.id, null),
          title: node.name,
          children: [
            ...folders(node.id),
            ...(inCollection.get(node.id) ?? []).map((id) => bookmarkNode(node.id, id)),
          ],
        }));
    const nodes = [
      ...folders(null),
      ...rows.filter((row) => !placed.has(row.id)).map((row) => bookmarkNode(null, row.id)),
    ];
    return { nodes, highestId: ids.highest };
  });
}

export interface ApplyResult {
  created: number;
  updated: number;
  moved: number;
  removed: number;
  foldersCreated: number;
  foldersRemoved: number;
}

/**
 * Takes over the tree Floccus uploaded (ADR 0069): known ids are renamed or moved, new ids are
 * created (an address already saved is reused), known ids that are missing are removed – a
 * bookmark left in no collection and not at the top goes to the trash, never deleted for good.
 */
export function applyTree(db: Db, userId: string, nodes: XbelNode[]): ApplyResult {
  return db.transaction((tx) => {
    const known = new Map(idRows(tx, userId).map((row) => [row.num, row]));
    const seen = new Set<number>();
    const visit = (list: XbelNode[]) => {
      for (const node of list) {
        seen.add(node.id);
        if (node.kind === 'folder') visit(node.children);
      }
    };
    visit(nodes);
    const missing = [...known.values()].filter((row) => !seen.has(row.num));
    if (missing.length > 20 && missing.length > known.size * MAX_REMOVED_SHARE) {
      throw new AppError(
        'CONFLICT',
        `The upload would remove ${String(missing.length)} of ${String(known.size)} items; refused as a safety measure`,
      );
    }

    const result: ApplyResult = {
      created: 0,
      updated: 0,
      moved: 0,
      removed: 0,
      foldersCreated: 0,
      foldersRemoved: 0,
    };
    const tree = loadCollectionTree(tx, userId);
    let highest = Math.max(0, ...known.keys());
    const remember = (
      num: number,
      kind: 'folder' | 'placement',
      collectionId: string | null,
      bookmarkId: string | null,
    ) => {
      tx.insert(floccusIds)
        .values({ userId, num, kind, collectionId, bookmarkId })
        .onConflictDoUpdate({
          target: [floccusIds.userId, floccusIds.num],
          set: { kind, collectionId, bookmarkId },
        })
        .run();
      known.set(num, { userId, num, kind, collectionId, bookmarkId });
      highest = Math.max(highest, num);
    };
    const link = (bookmarkId: string, collectionId: string | null) => {
      if (collectionId === null) return;
      tx.insert(bookmarkCollections)
        .values({ bookmarkId, collectionId })
        .onConflictDoNothing()
        .run();
    };
    const unlink = (bookmarkId: string, collectionId: string | null) => {
      if (collectionId === null) return;
      tx.delete(bookmarkCollections)
        .where(
          and(
            eq(bookmarkCollections.bookmarkId, bookmarkId),
            eq(bookmarkCollections.collectionId, collectionId),
          ),
        )
        .run();
    };

    const walk = (list: XbelNode[], parent: string | null) => {
      for (const node of list) {
        const row = known.get(node.id);
        if (node.kind === 'folder') {
          const name = (node.title || 'Folder').slice(0, COLLECTION_NAME_MAX);
          let collectionId = row?.kind === 'folder' ? row.collectionId : null;
          const current = collectionId ? tree.byId.get(collectionId) : undefined;
          if (current && collectionId) {
            const changes: { name?: string; parentId?: string | null } = {};
            if (current.name !== name) changes.name = name;
            // Never under itself or one of its children.
            if (
              (current.parentId ?? null) !== parent &&
              !(parent && tree.descendants(collectionId).includes(parent))
            ) {
              changes.parentId = parent;
            }
            if (Object.keys(changes).length > 0) {
              tx.update(collections).set(changes).where(eq(collections.id, collectionId)).run();
              result.updated += 1;
            }
          } else {
            collectionId = tx
              .insert(collections)
              .values({ userId, parentId: parent, name, sortOrder: 0 })
              .returning({ id: collections.id })
              .get().id;
            remember(node.id, 'folder', collectionId, null);
            result.foldersCreated += 1;
          }
          walk(node.children, collectionId);
          continue;
        }
        if (!isWeb(node.url)) continue;
        const existing =
          row?.kind === 'placement' && row.bookmarkId
            ? tx.select().from(bookmarks).where(eq(bookmarks.id, row.bookmarkId)).get()
            : undefined;
        if (existing?.userId === userId) {
          const changes: Partial<typeof bookmarks.$inferInsert> = {};
          if (node.title !== '' && node.title !== existing.title && node.title !== existing.url) {
            changes.title = node.title;
          }
          if (normalizeUrl(node.url) !== existing.normalizedUrl) {
            changes.url = node.url;
            changes.normalizedUrl = normalizeUrl(node.url);
          }
          if (Object.keys(changes).length > 0) {
            tx.update(bookmarks).set(changes).where(eq(bookmarks.id, existing.id)).run();
            result.updated += 1;
          }
          if ((row?.collectionId ?? null) !== parent) {
            unlink(existing.id, row?.collectionId ?? null);
            link(existing.id, parent);
            remember(node.id, 'placement', parent, existing.id);
            result.moved += 1;
          }
          continue;
        }
        // New in the browser: reuse a saved address, else create it.
        const normalized = normalizeUrl(node.url);
        let bookmarkId = tx
          .select({ id: bookmarks.id })
          .from(bookmarks)
          .where(
            and(
              eq(bookmarks.userId, userId),
              eq(bookmarks.normalizedUrl, normalized),
              ne(bookmarks.status, 'trashed'),
            ),
          )
          .get()?.id;
        if (!bookmarkId) {
          bookmarkId = tx
            .insert(bookmarks)
            .values({
              userId,
              url: node.url,
              normalizedUrl: normalized,
              title: node.title,
              source: 'api',
              metadataState: 'pending',
            })
            .returning({ id: bookmarks.id })
            .get().id;
          enqueueJob(
            tx,
            FETCH_METADATA,
            { bookmarkId, applyRules: true },
            { dedupeKey: `${FETCH_METADATA}:${bookmarkId}` },
          );
          result.created += 1;
        }
        link(bookmarkId, parent);
        remember(node.id, 'placement', parent, bookmarkId);
      }
    };
    walk(nodes, null);

    // Gone in the browser: placements first, then folders.
    const touched = new Set<string>();
    for (const row of missing) {
      if (row.kind === 'placement' && row.bookmarkId) {
        unlink(row.bookmarkId, row.collectionId);
        touched.add(row.bookmarkId);
      }
    }
    const stillPlaced = new Set(
      [...known.values()]
        .filter((row) => row.kind === 'placement' && seen.has(row.num) && row.bookmarkId)
        .map((row) => row.bookmarkId ?? ''),
    );
    const orphans = [...touched].filter((id) => !stillPlaced.has(id));
    if (orphans.length > 0) {
      const now = new Date();
      result.removed = tx
        .update(bookmarks)
        .set({ status: 'trashed', trashedAt: now })
        .where(
          and(
            eq(bookmarks.userId, userId),
            inArray(bookmarks.id, orphans),
            ne(bookmarks.status, 'trashed'),
            // Still in a collection Floccus does not show (e.g. it was added meanwhile): keep.
            sql`NOT EXISTS (SELECT 1 FROM bookmark_collections bc WHERE bc.bookmark_id = ${bookmarks.id})`,
          ),
        )
        .run().changes;
    }
    for (const row of missing) {
      if (row.kind === 'folder' && row.collectionId) {
        const removed = tx
          .delete(collections)
          .where(and(eq(collections.id, row.collectionId), eq(collections.userId, userId)))
          .run().changes;
        result.foldersRemoved += removed;
      }
    }
    if (missing.length > 0) {
      tx.delete(floccusIds)
        .where(
          and(
            eq(floccusIds.userId, userId),
            inArray(
              floccusIds.num,
              missing.map((row) => row.num),
            ),
          ),
        )
        .run();
    }
    return result;
  });
}
