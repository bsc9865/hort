import {
  and,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  collections,
  eq,
  ne,
  tags,
  uuidv7,
  type Db,
} from '@hort/db';
import type { ImportedBookmark, ParsedImport } from '@hort/importers';
import { enqueueJobs } from '@hort/jobs';
import { normalizeUrl, type ImportResult } from '@hort/shared';
import type { AssetStore } from '../assets/store.js';
import { sniffImageType } from '../assets/store.js';
import { FETCH_METADATA } from '../bookmarks/fetch-metadata-job.js';

/** Bulk work runs after anything the user triggers interactively. */
export const IMPORT_JOB_PRIORITY = -10;
const CHUNK = 400;

export interface ImportOptions {
  skipDuplicates: boolean;
}

interface Group {
  first: ImportedBookmark;
  normalizedUrl: string;
  description: string;
  note: string;
  iconDataUrl: string | null;
  addedAt: Date | null;
  readState: ImportedBookmark['readState'];
  pinned: boolean;
  tags: Map<string, string>; // lower-case → display name
  folderKeys: Set<string>;
}

const pathKey = (path: string[]) => path.join('\u0000');

function chunks<T>(items: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) result.push(items.slice(i, i + CHUNK));
  return result;
}

/** Same URL several times in the file → one bookmark in several collections, tags merged. */
function groupByUrl(items: ImportedBookmark[]): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const item of items) {
    const normalizedUrl = normalizeUrl(item.url);
    let group = groups.get(normalizedUrl);
    if (!group) {
      group = {
        first: item,
        normalizedUrl,
        description: item.description,
        note: item.note,
        iconDataUrl: item.iconDataUrl,
        addedAt: item.addedAt,
        readState: item.readState,
        pinned: item.pinned,
        tags: new Map(),
        folderKeys: new Set(),
      };
      groups.set(normalizedUrl, group);
    } else {
      group.description ||= item.description;
      group.note ||= item.note;
      group.iconDataUrl ??= item.iconDataUrl;
      group.readState ??= item.readState;
      group.pinned ||= item.pinned;
      if (item.addedAt && (!group.addedAt || item.addedAt < group.addedAt))
        group.addedAt = item.addedAt;
    }
    for (const tag of item.tags)
      if (!group.tags.has(tag.toLowerCase())) group.tags.set(tag.toLowerCase(), tag);
    if (item.folderPath.length > 0) group.folderKeys.add(pathKey(item.folderPath));
  }
  return groups;
}

/**
 * Writes a parsed import for one user in a single transaction: folders become (reused)
 * nested collections, tags are matched case-insensitively, duplicate URLs are merged or
 * skipped, and metadata jobs are queued at low priority.
 */
export function applyImport(
  db: Db,
  assets: AssetStore,
  userId: string,
  parsed: ParsedImport,
  options: ImportOptions,
): Omit<ImportResult, 'format'> {
  const groups = groupByUrl(parsed.bookmarks);
  const merged = parsed.bookmarks.length - groups.size;

  return db.transaction((tx) => {
    // ---- collections: reuse existing ones with the same name under the same parent ----
    const existingCollections = tx
      .select({
        id: collections.id,
        parentId: collections.parentId,
        name: collections.name,
        isSmart: collections.isSmart,
      })
      .from(collections)
      .where(eq(collections.userId, userId))
      .all();
    // Smart lists cannot hold bookmarks (ADR 0044): a folder with the same name gets its own.
    const byParentAndName = new Map(
      existingCollections
        .filter((c) => !c.isSmart)
        .map((c) => [`${c.parentId ?? ''}|${c.name}`, c.id]),
    );
    const siblingCount = new Map<string, number>();
    for (const c of existingCollections)
      siblingCount.set(c.parentId ?? '', (siblingCount.get(c.parentId ?? '') ?? 0) + 1);

    const collectionIdByPath = new Map<string, string>();
    let collectionsCreated = 0;
    const allPaths = [...parsed.folders, ...parsed.bookmarks.map((b) => b.folderPath)];
    for (const path of allPaths) {
      let parentId: string | null = null;
      for (let depth = 1; depth <= path.length; depth++) {
        const key = pathKey(path.slice(0, depth));
        let id = collectionIdByPath.get(key);
        if (!id) {
          const name = path[depth - 1] ?? 'Untitled';
          id = byParentAndName.get(`${parentId ?? ''}|${name}`);
          if (!id) {
            const sortOrder = siblingCount.get(parentId ?? '') ?? 0;
            siblingCount.set(parentId ?? '', sortOrder + 1);
            id = uuidv7();
            tx.insert(collections).values({ id, userId, parentId, name, sortOrder }).run();
            byParentAndName.set(`${parentId ?? ''}|${name}`, id);
            collectionsCreated += 1;
          }
          collectionIdByPath.set(key, id);
        }
        parentId = id;
      }
    }

    // ---- duplicates against existing bookmarks ----
    const existingUrls = new Set<string>();
    if (options.skipDuplicates) {
      for (const row of tx
        .select({ normalizedUrl: bookmarks.normalizedUrl })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, userId), ne(bookmarks.status, 'trashed')))
        .all()) {
        existingUrls.add(row.normalizedUrl);
      }
    }
    const toCreate = [...groups.values()].filter((g) => !existingUrls.has(g.normalizedUrl));

    // ---- tags: case-insensitive reuse ----
    const tagIdByLower = new Map(
      tx
        .select({ id: tags.id, name: tags.name })
        .from(tags)
        .where(eq(tags.userId, userId))
        .all()
        .map((t) => [t.name.toLowerCase(), t.id]),
    );
    let tagsCreated = 0;
    for (const group of toCreate) {
      for (const [lower, name] of group.tags) {
        if (!tagIdByLower.has(lower)) {
          const id = uuidv7();
          tx.insert(tags).values({ id, userId, name }).run();
          tagIdByLower.set(lower, id);
          tagsCreated += 1;
        }
      }
    }

    // ---- bookmarks and links ----
    const now = new Date();
    const bookmarkRows: (typeof bookmarks.$inferInsert)[] = [];
    const collectionLinks: (typeof bookmarkCollections.$inferInsert)[] = [];
    const tagLinks: (typeof bookmarkTags.$inferInsert)[] = [];
    for (const group of toCreate) {
      const createdAt = group.addedAt ?? now;
      // Time-ordered ids from the original date keep the library sorted chronologically.
      const id = uuidv7(createdAt.getTime());
      let faviconAssetId: string | null = null;
      if (group.iconDataUrl) {
        const data = Buffer.from(
          group.iconDataUrl.slice(group.iconDataUrl.indexOf(',') + 1),
          'base64',
        );
        const type = sniffImageType(data);
        if (type) faviconAssetId = assets.save(data, type).id;
      }
      bookmarkRows.push({
        id,
        userId,
        url: group.first.url,
        normalizedUrl: group.normalizedUrl,
        title: group.first.title,
        description: group.description,
        note: group.note,
        source: 'import',
        readState: group.readState ?? 'unread',
        pinned: group.pinned,
        faviconAssetId,
        metadataState: 'pending',
        createdAt,
        updatedAt: now,
      });
      for (const key of group.folderKeys) {
        const collectionId = collectionIdByPath.get(key);
        if (collectionId) collectionLinks.push({ bookmarkId: id, collectionId });
      }
      for (const lower of group.tags.keys()) {
        const tagId = tagIdByLower.get(lower);
        if (tagId) tagLinks.push({ bookmarkId: id, tagId, origin: 'user', confirmed: true });
      }
    }
    for (const rows of chunks(bookmarkRows)) tx.insert(bookmarks).values(rows).run();
    for (const rows of chunks(collectionLinks)) tx.insert(bookmarkCollections).values(rows).run();
    for (const rows of chunks(tagLinks)) tx.insert(bookmarkTags).values(rows).run();

    enqueueJobs(
      tx,
      FETCH_METADATA,
      bookmarkRows.map((row) => ({
        payload: { bookmarkId: row.id },
        dedupeKey: `${FETCH_METADATA}:${row.id ?? ''}`,
      })),
      { priority: IMPORT_JOB_PRIORITY, maxAttempts: 3 },
    );

    return {
      created: bookmarkRows.length,
      duplicatesSkipped: groups.size - toCreate.length,
      merged,
      invalidSkipped: parsed.skipped.length,
      collectionsCreated,
      tagsCreated,
      tabsCreated: 0,
    };
  });
}
