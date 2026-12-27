import {
  and,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  pageWatches,
  summaries,
  collections,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  highlights,
  eq,
  isNotNull,
  ne,
  rules,
  tags,
  uuidv7,
  type Db,
  type DbExecutor,
} from '@hort/db';
import { enqueueJobs } from '@hort/jobs';
import {
  colorBucket,
  httpUrlSchema,
  normalizeUrl,
  RULES_MAX,
  type ExportV1,
  type ImportResult,
  type RuleAction,
} from '@hort/shared';
import { FETCH_METADATA } from '../bookmarks/fetch-metadata-job.js';
import { EPUB_MIME } from '../uploads/epub-text.js';
import { EXTRACT_PDF_TEXT } from '../uploads/pdf-text.js';
import { nextSortOrder } from '../dashboard/service.js';
import { listRules } from '../rules/engine.js';
import { IMPORT_JOB_PRIORITY, type ImportOptions } from './service.js';

const CHUNK = 400;

function chunks<T>(items: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) result.push(items.slice(i, i + CHUNK));
  return result;
}

/** Parents before children, so parent ids are always mapped first (cycles are broken). */
function topological<T extends { id: string; parentId: string | null }>(rows: T[]): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const done = new Set<string>();
  const result: T[] = [];
  const visit = (row: T, path: Set<string>) => {
    if (done.has(row.id)) return;
    const parent = row.parentId ? byId.get(row.parentId) : undefined;
    if (parent && !path.has(parent.id)) visit(parent, new Set([...path, row.id]));
    done.add(row.id);
    result.push(row);
  };
  for (const row of rows) visit(row, new Set());
  return result;
}

interface TabShape {
  name: string;
  groups: {
    name: string;
    column: number;
    sortOrder: number;
    items: { bookmarkId: string; sortOrder: number }[];
  }[];
}

/** What makes two cockpit tabs the same: name, groups in order and the links in each. */
function tabSignature(tab: TabShape, bookmarkId: (id: string) => string | undefined): string {
  const groups = [...tab.groups].sort(
    (a, b) => a.column - b.column || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
  return JSON.stringify([
    tab.name,
    groups.map((group) => [
      group.name,
      group.column,
      [...group.items]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => bookmarkId(item.bookmarkId) ?? null),
    ]),
  ]);
}

function existingTabSignatures(tx: DbExecutor, userId: string): Set<string> {
  const tabRows = tx
    .select({ id: dashboardTabs.id, name: dashboardTabs.name })
    .from(dashboardTabs)
    .where(eq(dashboardTabs.userId, userId))
    .all();
  const groupRows = tx
    .select({
      id: dashboardGroups.id,
      tabId: dashboardGroups.tabId,
      name: dashboardGroups.name,
      column: dashboardGroups.column,
      sortOrder: dashboardGroups.sortOrder,
    })
    .from(dashboardGroups)
    .where(eq(dashboardGroups.userId, userId))
    .all();
  const itemRows = tx
    .select({
      groupId: dashboardItems.groupId,
      bookmarkId: dashboardItems.bookmarkId,
      sortOrder: dashboardItems.sortOrder,
    })
    .from(dashboardItems)
    .where(eq(dashboardItems.userId, userId))
    .all();
  return new Set(
    tabRows.map((tab) =>
      tabSignature(
        {
          name: tab.name,
          groups: groupRows
            .filter((group) => group.tabId === tab.id)
            .map((group) => ({
              ...group,
              items: itemRows.filter((item) => item.groupId === group.id),
            })),
        },
        (id) => id,
      ),
    ),
  );
}

/**
 * Restores a Hort JSON export into a user's account in one transaction. All ids are new
 * (works on the same instance), tags and collections are reused by name, URLs that are
 * already saved are skipped (their cockpit links point to the existing bookmark), the cockpit
 * tabs are appended. Account settings are left unchanged.
 */
export function applyHortImport(
  db: Db,
  userId: string,
  data: ExportV1,
  options: ImportOptions,
): Omit<ImportResult, 'format'> {
  return db.transaction((tx) => {
    // ---- tags (unique per user by name, case-insensitive) ----
    const tagIdByLower = new Map(
      tx
        .select({ id: tags.id, name: tags.name })
        .from(tags)
        .where(eq(tags.userId, userId))
        .all()
        .map((t) => [t.name.toLowerCase(), t.id]),
    );
    const tagMap = new Map<string, string>();
    let tagsCreated = 0;
    for (const tag of topological(data.tags)) {
      const existing = tagIdByLower.get(tag.name.toLowerCase());
      if (existing) {
        tagMap.set(tag.id, existing);
        continue;
      }
      const id = uuidv7();
      tx.insert(tags)
        .values({
          id,
          userId,
          name: tag.name,
          color: tag.color,
          parentId: tag.parentId ? (tagMap.get(tag.parentId) ?? null) : null,
          createdAt: new Date(tag.createdAt),
        })
        .run();
      tagIdByLower.set(tag.name.toLowerCase(), id);
      tagMap.set(tag.id, id);
      tagsCreated += 1;
    }

    // ---- collections (reused by name under the same parent, smart lists only as such) ----
    const kindKey = (parentId: string | null, name: string, smart: boolean) =>
      `${parentId ?? ''}|${name}|${smart ? 'smart' : 'plain'}`;
    const existingCollections = new Map(
      tx
        .select({
          id: collections.id,
          parentId: collections.parentId,
          name: collections.name,
          isSmart: collections.isSmart,
        })
        .from(collections)
        .where(eq(collections.userId, userId))
        .all()
        .map((c) => [kindKey(c.parentId, c.name, c.isSmart), c.id]),
    );
    const collectionMap = new Map<string, string>();
    let collectionsCreated = 0;
    for (const collection of topological(data.collections)) {
      const parentId = collection.parentId
        ? (collectionMap.get(collection.parentId) ?? null)
        : null;
      const key = kindKey(
        parentId,
        collection.name,
        collection.isSmart && collection.smartQuery !== null,
      );
      const existing = existingCollections.get(key);
      if (existing) {
        collectionMap.set(collection.id, existing);
        continue;
      }
      const id = uuidv7();
      tx.insert(collections)
        .values({
          id,
          userId,
          parentId,
          name: collection.name,
          icon: collection.icon,
          color: collection.color,
          sortOrder: collection.sortOrder,
          isSmart: collection.isSmart && collection.smartQuery !== null,
          smartQuery: collection.isSmart ? collection.smartQuery : null,
          createdAt: new Date(collection.createdAt),
          updatedAt: new Date(collection.updatedAt),
        })
        .run();
      existingCollections.set(key, id);
      collectionMap.set(collection.id, id);
      collectionsCreated += 1;
    }

    // ---- bookmarks ----
    const existingByUrl = new Map<string, string>();
    if (options.skipDuplicates) {
      for (const row of tx
        .select({ id: bookmarks.id, normalizedUrl: bookmarks.normalizedUrl })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, userId), ne(bookmarks.status, 'trashed')))
        .all()) {
        existingByUrl.set(row.normalizedUrl, row.id);
      }
    }
    // Uploaded files are stored once per content (ADR 0060), so a hash in the file must not
    // open someone else's file: only files this account already has are linked again.
    const ownFiles = new Set(
      tx
        .select({ fileId: bookmarks.fileId })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, userId), isNotNull(bookmarks.fileId)))
        .all()
        .flatMap((row) => (row.fileId ? [row.fileId] : [])),
    );
    const bookmarkMap = new Map<string, string>();
    const bookmarkRows: (typeof bookmarks.$inferInsert)[] = [];
    const tagLinks: (typeof bookmarkTags.$inferInsert)[] = [];
    const watched: string[] = [];
    const summaryRows: (typeof summaries.$inferInsert)[] = [];
    const collectionLinks: (typeof bookmarkCollections.$inferInsert)[] = [];
    let duplicatesSkipped = 0;
    let invalidSkipped = 0;

    for (const bookmark of data.bookmarks) {
      // Notes and files (ADR 0060) have no web address: they get one for their new id.
      const local = /^hort:(note|file)\//.exec(bookmark.url)?.[1];
      if (!local && !httpUrlSchema.safeParse(bookmark.url).success) {
        invalidSkipped += 1;
        continue;
      }
      const createdAt = new Date(bookmark.createdAt);
      const id = uuidv7(createdAt.getTime());
      const url = local ? `hort:${local}/${id}` : bookmark.url;
      const normalizedUrl = local ? url : normalizeUrl(bookmark.url);
      // A note or file is a duplicate when its old address exists here (same account).
      const existing =
        bookmark.status !== 'trashed'
          ? existingByUrl.get(local ? bookmark.url : normalizedUrl)
          : undefined;
      if (existing) {
        bookmarkMap.set(bookmark.id, existing);
        duplicatesSkipped += 1;
        continue;
      }
      bookmarkMap.set(bookmark.id, id);
      bookmarkRows.push({
        id,
        userId,
        url,
        normalizedUrl,
        title: bookmark.title,
        description: bookmark.description,
        note: bookmark.note,
        type: bookmark.type,
        status: bookmark.status,
        readState: bookmark.readState,
        pinned: bookmark.pinned,
        source: bookmark.source,
        openCount: bookmark.openCount,
        lastOpenedAt: bookmark.lastOpenedAt ? new Date(bookmark.lastOpenedAt) : null,
        trashedAt: bookmark.trashedAt ? new Date(bookmark.trashedAt) : null,
        remindAt: bookmark.remindAt ? new Date(bookmark.remindAt) : null,
        // Trashed bookmarks, notes and files are not refreshed in the background.
        metadataState:
          bookmark.status === 'trashed' || bookmark.type !== 'link' ? 'done' : 'pending',
        // The file itself is in the data directory (or a backup), not in the export.
        ...(bookmark.file && ownFiles.has(bookmark.file.contentHash)
          ? {
              fileId: bookmark.file.contentHash,
              fileName: bookmark.file.name,
              fileMime: bookmark.file.mimeType,
              fileSize: bookmark.file.size,
              ...(bookmark.file.color
                ? {
                    fileColor: bookmark.file.color.toLowerCase(),
                    fileColorBucket: colorBucket(bookmark.file.color),
                  }
                : {}),
            }
          : {}),
        createdAt,
        updatedAt: new Date(bookmark.updatedAt),
      });
      if (bookmark.watched) watched.push(id);
      if (bookmark.summary) {
        summaryRows.push({
          bookmarkId: id,
          text: bookmark.summary.text,
          model: bookmark.summary.model,
          createdAt: new Date(bookmark.summary.createdAt),
        });
      }
      const seenTags = new Set<string>();
      for (const link of bookmark.tags) {
        const tagId = tagMap.get(link.tagId);
        if (tagId && !seenTags.has(tagId)) {
          seenTags.add(tagId);
          tagLinks.push({ bookmarkId: id, tagId, origin: link.origin, confirmed: link.confirmed });
        }
      }
      const seenCollections = new Set<string>();
      for (const link of bookmark.collections) {
        const collectionId = collectionMap.get(link.collectionId);
        if (collectionId && !seenCollections.has(collectionId)) {
          seenCollections.add(collectionId);
          collectionLinks.push({ bookmarkId: id, collectionId, sortOrder: link.sortOrder });
        }
      }
    }
    for (const rows of chunks(bookmarkRows)) tx.insert(bookmarks).values(rows).run();
    for (const rows of chunks(tagLinks)) tx.insert(bookmarkTags).values(rows).run();
    for (const rows of chunks(collectionLinks)) tx.insert(bookmarkCollections).values(rows).run();
    for (const rows of chunks(summaryRows)) tx.insert(summaries).values(rows).run();
    // Uploaded PDFs and e-books get their text extracted again for search (ADR 0067).
    enqueueJobs(
      tx,
      EXTRACT_PDF_TEXT,
      bookmarkRows
        .filter(
          (row) =>
            (row.type === 'pdf' || (row.type === 'file' && row.fileMime === EPUB_MIME)) &&
            row.fileId,
        )
        .map((row) => ({
          payload: { bookmarkId: row.id },
          dedupeKey: `${EXTRACT_PDF_TEXT}:${row.id ?? ''}`,
        })),
    );
    // Watched pages (ADR 0055) start over with a new baseline.
    const dueAt = new Date();
    for (const rows of chunks(watched.map((bookmarkId) => ({ bookmarkId, userId, dueAt })))) {
      tx.insert(pageWatches).values(rows).run();
    }

    // ---- cockpit (appended after existing tabs) ----
    const groupMap = new Map<string, string>();
    let tabOrder = nextSortOrder(tx, dashboardTabs, eq(dashboardTabs.userId, userId));
    // Importing the same backup again must not double the cockpit: with "skip duplicates", a
    // tab equal to one already there (name, groups, links) is left out. A tab that only shares
    // the name is still added, so nothing of the file is lost.
    const existingTabs = options.skipDuplicates
      ? existingTabSignatures(tx, userId)
      : new Set<string>();
    const tabs = [...data.dashboard.tabs]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter((tab) => !existingTabs.has(tabSignature(tab, (id) => bookmarkMap.get(id))));
    for (const tab of tabs) {
      const tabId = uuidv7();
      tx.insert(dashboardTabs)
        .values({
          id: tabId,
          userId,
          name: tab.name,
          color: tab.color,
          columns: tab.columns,
          sortOrder: tabOrder++,
        })
        .run();
      for (const group of tab.groups) {
        const groupId = uuidv7();
        groupMap.set(group.id, groupId);
        tx.insert(dashboardGroups)
          .values({
            id: groupId,
            userId,
            tabId,
            name: group.name,
            color: group.color,
            column: Math.min(group.column, tab.columns),
            sortOrder: group.sortOrder,
            sortMode: group.sortMode,
          })
          .run();
        const seen = new Set<string>();
        const items = group.items
          .map((item) => ({ ...item, bookmarkId: bookmarkMap.get(item.bookmarkId) }))
          .filter((item): item is typeof item & { bookmarkId: string } => {
            if (!item.bookmarkId || seen.has(item.bookmarkId)) return false;
            seen.add(item.bookmarkId);
            return true;
          })
          .map((item) => ({
            id: uuidv7(),
            userId,
            groupId,
            bookmarkId: item.bookmarkId,
            color: item.color,
            sortOrder: item.sortOrder,
          }));
        for (const rows of chunks(items)) tx.insert(dashboardItems).values(rows).run();
      }
    }

    // ---- highlights (on imported and on already saved bookmarks, without repeats) ----
    const existingHighlights = new Set(
      tx
        .select({
          bookmarkId: highlights.bookmarkId,
          text: highlights.text,
          position: highlights.position,
        })
        .from(highlights)
        .where(eq(highlights.userId, userId))
        .all()
        .map((h) => `${h.bookmarkId}|${String(h.position)}|${h.text}`),
    );
    const highlightRows = (data.highlights ?? []).flatMap((h) => {
      const bookmarkId = bookmarkMap.get(h.bookmarkId);
      const key = `${bookmarkId ?? ''}|${String(h.position)}|${h.text}`;
      if (!bookmarkId || existingHighlights.has(key)) return [];
      existingHighlights.add(key);
      return [
        {
          id: uuidv7(new Date(h.createdAt).getTime()),
          userId,
          bookmarkId,
          text: h.text,
          prefix: h.prefix,
          suffix: h.suffix,
          position: h.position,
          color: h.color,
          note: h.note,
          ...(h.review
            ? {
                reviewDueAt: new Date(h.review.dueAt),
                reviewIntervalDays: h.review.intervalDays,
                reviewEase: h.review.ease,
                reviewReps: h.review.reps,
              }
            : {}),
          createdAt: new Date(h.createdAt),
          updatedAt: new Date(h.updatedAt),
        },
      ];
    });
    for (const rows of chunks(highlightRows)) tx.insert(highlights).values(rows).run();

    // ---- rules (ADR 0045): targets mapped to the imported ids, repeats skipped ----
    const existingRules = listRules(tx, userId);
    const ruleKeys = new Set(existingRules.map((rule) => `${rule.name}|${rule.query}`));
    let ruleCount = existingRules.length;
    const now = new Date();
    for (const rule of data.rules ?? []) {
      const key = `${rule.name}|${rule.query}`;
      if (ruleKeys.has(key) || ruleCount >= RULES_MAX) continue;
      const actions = rule.actions.flatMap((action): RuleAction[] => {
        if (action.type === 'addToCollection' || action.type === 'moveToCollection') {
          const collectionId = collectionMap.get(action.collectionId);
          return collectionId ? [{ ...action, collectionId }] : [];
        }
        if (action.type === 'addToGroup') {
          const groupId = groupMap.get(action.groupId);
          return groupId ? [{ ...action, groupId }] : [];
        }
        return [action];
      });
      if (actions.length === 0) continue;
      ruleKeys.add(key);
      ruleCount += 1;
      tx.insert(rules)
        .values({
          userId,
          name: rule.name,
          query: rule.query,
          onSave: rule.onSave,
          onSchedule: rule.onSchedule,
          enabled: rule.enabled,
          actions,
          lastScheduledAt: now,
          createdAt: new Date(rule.createdAt),
        })
        .run();
    }

    enqueueJobs(
      tx,
      FETCH_METADATA,
      bookmarkRows
        .filter((row) => row.status !== 'trashed' && (row.type ?? 'link') === 'link')
        .map((row) => ({
          payload: { bookmarkId: row.id },
          dedupeKey: `${FETCH_METADATA}:${row.id ?? ''}`,
        })),
      { priority: IMPORT_JOB_PRIORITY, maxAttempts: 3 },
    );

    return {
      created: bookmarkRows.length,
      duplicatesSkipped,
      merged: 0,
      invalidSkipped,
      collectionsCreated,
      tagsCreated,
      tabsCreated: tabs.length,
    };
  });
}
