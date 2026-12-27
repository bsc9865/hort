import {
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
  rules,
  tags,
  users,
  uuidv7,
  type Db,
} from '@hort/db';
import { parseNetscapeBookmarks } from '@hort/importers';
import { toNetscapeHtml } from '@hort/exporters';
import { normalizeUrl, type ExportV1 } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { applyHortImport } from '../imports/hort-json.js';
import { applyImport } from '../imports/service.js';
import { createTestApp } from '../test/harness.js';
import { buildExport } from './build.js';

const day = (n: number) => new Date(Date.UTC(2024, 0, n, 12, 30, 15, 0));

function createUser(db: Db, email: string): string {
  return db.insert(users).values({ email, passwordHash: 'x' }).returning().get().id;
}

/** A data set that uses every feature the export has to carry. */
function seed(db: Db, userId: string) {
  const tag = (name: string, parentId: string | null = null, color: string | null = null) =>
    db
      .insert(tags)
      .values({ id: uuidv7(), userId, name, parentId, color, createdAt: day(1) })
      .returning()
      .get().id;
  const dev = tag('dev', null, 'blue');
  const rust = tag('rust', dev);
  const reading = tag('reading list');

  const collection = (
    name: string,
    parentId: string | null = null,
    extra: Partial<typeof collections.$inferInsert> = {},
  ) =>
    db
      .insert(collections)
      .values({
        id: uuidv7(),
        userId,
        name,
        parentId,
        createdAt: day(2),
        updatedAt: day(3),
        ...extra,
      })
      .returning()
      .get().id;
  const work = collection('Work', null, { color: 'red', icon: 'briefcase', sortOrder: 1 });
  const tools = collection('Tools', work, { sortOrder: 0 });
  collection('Empty', null, { sortOrder: 2 });
  collection('Unread', null, { isSmart: true, smartQuery: 'is:unread', sortOrder: 3 });

  const bookmark = (url: string, extra: Partial<typeof bookmarks.$inferInsert> = {}) =>
    db
      .insert(bookmarks)
      .values({
        id: uuidv7(),
        userId,
        url,
        normalizedUrl: normalizeUrl(url),
        title: `Title of ${url}`,
        createdAt: day(5),
        updatedAt: day(6),
        ...extra,
      })
      .returning()
      .get().id;
  const full = bookmark('https://full.example/page?q=1', {
    description: 'Description with "quotes" & <brackets>',
    note: '# Note\n\n- with **markdown**\n- and lines',
    status: 'catalog',
    readState: 'read',
    pinned: true,
    source: 'extension',
    openCount: 7,
    lastOpenedAt: day(7),
    remindAt: day(9),
  });
  const plain = bookmark('https://plain.example/', { title: '' });
  // An uploaded image with its main color (ADR 0060, 0072).
  bookmark('hort:file/photo', {
    type: 'image',
    fileId: 'a'.repeat(64),
    fileName: 'photo.png',
    fileMime: 'image/png',
    fileSize: 1234,
    fileColor: '#2563eb',
    fileColorBucket: 'blue',
  });
  const trashed = bookmark('https://trashed.example/', { status: 'trashed', trashedAt: day(8) });
  db.insert(pageWatches)
    .values({ bookmarkId: full, userId, dueAt: day(10) })
    .run();
  db.insert(summaries)
    .values({ bookmarkId: full, text: 'In short.', model: 'm', createdAt: day(10) })
    .run();

  db.insert(bookmarkTags)
    .values([
      { bookmarkId: full, tagId: rust, origin: 'user', confirmed: true },
      { bookmarkId: full, tagId: reading, origin: 'ai', confirmed: false },
      { bookmarkId: plain, tagId: dev, origin: 'rule', confirmed: true },
    ])
    .run();
  db.insert(bookmarkCollections)
    .values([
      { bookmarkId: full, collectionId: tools, sortOrder: 2 },
      { bookmarkId: full, collectionId: work, sortOrder: 0 },
      { bookmarkId: trashed, collectionId: work, sortOrder: 1 },
    ])
    .run();

  const tab = db
    .insert(dashboardTabs)
    .values({ id: uuidv7(), userId, name: 'Daily', color: 'green', columns: 3, sortOrder: 0 })
    .returning()
    .get().id;
  db.insert(dashboardTabs)
    .values({ id: uuidv7(), userId, name: 'Empty tab', columns: 1, sortOrder: 1 })
    .run();
  const left = db
    .insert(dashboardGroups)
    .values({
      id: uuidv7(),
      userId,
      tabId: tab,
      name: 'Left',
      color: 'pink',
      column: 1,
      sortOrder: 0,
      sortMode: 'alpha',
    })
    .returning()
    .get().id;
  const right = db
    .insert(dashboardGroups)
    .values({ id: uuidv7(), userId, tabId: tab, name: 'Right', column: 3, sortOrder: 0 })
    .returning()
    .get().id;
  db.insert(dashboardItems)
    .values([
      { id: uuidv7(), userId, groupId: left, bookmarkId: full, color: 'amber', sortOrder: 0 },
      { id: uuidv7(), userId, groupId: left, bookmarkId: trashed, sortOrder: 1 },
      { id: uuidv7(), userId, groupId: right, bookmarkId: full, sortOrder: 0 },
    ])
    .run();
  db.insert(rules)
    .values([
      {
        userId,
        name: 'Tools pages',
        query: 'site:tools.example -tag:done',
        onSave: true,
        onSchedule: true,
        enabled: false,
        actions: [
          { type: 'addTags', tags: ['tool'] },
          { type: 'moveToCollection', collectionId: tools },
          { type: 'addToGroup', groupId: right },
          { type: 'markRead' },
        ],
        createdAt: day(4),
      },
      { userId, name: 'Pin', query: 'is:unread', actions: [{ type: 'pin' }], createdAt: day(5) },
    ])
    .run();
  db.insert(highlights)
    .values([
      {
        userId,
        bookmarkId: full,
        text: 'the important sentence',
        prefix: 'Read ',
        suffix: ' carefully.',
        position: 120,
        color: 'green',
        note: 'Remember **this**',
        reviewDueAt: day(11),
        reviewIntervalDays: 3,
        reviewEase: 235,
        reviewReps: 2,
        createdAt: day(8),
        updatedAt: day(9),
      },
      { userId, bookmarkId: trashed, text: 'kept in the trash', position: 0 },
    ])
    .run();
}

/** An upload of the seeded photo in another account. */
function ownPhoto(db: Db, userId: string) {
  db.insert(bookmarks)
    .values({
      userId,
      url: 'hort:file/own',
      normalizedUrl: 'hort:file/own',
      type: 'image',
      title: 'own',
      fileId: 'a'.repeat(64),
      fileName: 'own.png',
      fileMime: 'image/png',
      fileSize: 1234,
    })
    .run();
}

/** Replaces file-local ids by natural keys so two exports can be compared. */
function normalize(data: ExportV1) {
  const tagById = new Map(data.tags.map((t) => [t.id, t]));
  const tagPath = (id: string): string => {
    const tag = tagById.get(id);
    if (!tag) return '?';
    return tag.parentId ? `${tagPath(tag.parentId)}/${tag.name}` : tag.name;
  };
  const collectionById = new Map(data.collections.map((c) => [c.id, c]));
  const collectionPath = (id: string): string => {
    const c = collectionById.get(id);
    if (!c) return '?';
    return c.parentId ? `${collectionPath(c.parentId)}/${c.name}` : c.name;
  };
  // Notes and files get a new address with their new id on import.
  const localUrl = (url: string) => url.replace(/^(hort:(?:note|file))\/.*$/, '$1');
  const bookmarkKey = new Map(
    data.bookmarks.map((b) => [b.id, `${localUrl(b.url)}@${b.createdAt}`]),
  );
  const groupName = new Map(
    data.dashboard.tabs.flatMap((tab) => tab.groups.map((g) => [g.id, `${tab.name}/${g.name}`])),
  );
  const sortBy = <T>(items: T[], key: (item: T) => string) =>
    [...items].sort((a, b) => key(a).localeCompare(key(b)));

  return {
    tags: sortBy(
      data.tags.map(({ id, parentId: _p, ...rest }) => ({ ...rest, path: tagPath(id) })),
      (t) => t.path,
    ),
    collections: sortBy(
      data.collections.map(({ id, parentId: _p, ...rest }) => ({
        ...rest,
        path: collectionPath(id),
      })),
      (c) => c.path,
    ),
    bookmarks: sortBy(
      data.bookmarks.map(({ id: _id, ...rest }) => ({
        ...rest,
        url: localUrl(rest.url),
        tags: sortBy(
          rest.tags.map((t) => ({ ...t, tagId: tagPath(t.tagId) })),
          (t) => t.tagId,
        ),
        collections: sortBy(
          rest.collections.map((c) => ({ ...c, collectionId: collectionPath(c.collectionId) })),
          (c) => c.collectionId,
        ),
      })),
      (b) => `${localUrl(b.url)}@${b.createdAt}`,
    ),
    dashboard: [...data.dashboard.tabs]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(({ id: _id, sortOrder: _s, groups, ...tab }) => ({
        ...tab,
        groups: sortBy(
          groups,
          (g) => `${String(g.column)}-${String(g.sortOrder).padStart(5, '0')}`,
        ).map(({ id: _gid, items, ...group }) => ({
          ...group,
          items: [...items]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((item) => ({ ...item, bookmarkId: bookmarkKey.get(item.bookmarkId) })),
        })),
      })),
    highlights: sortBy(
      (data.highlights ?? []).map((h) => ({ ...h, bookmarkId: bookmarkKey.get(h.bookmarkId) })),
      (h) => `${h.bookmarkId ?? ''}-${h.text}`,
    ),
    rules: (data.rules ?? []).map((rule) => ({
      ...rule,
      actions: rule.actions.map((action) =>
        action.type === 'moveToCollection' || action.type === 'addToCollection'
          ? { ...action, collectionId: collectionPath(action.collectionId) }
          : action.type === 'addToGroup'
            ? { ...action, groupId: groupName.get(action.groupId) }
            : action,
      ),
    })),
  };
}

describe('JSON round trip (export → import → export)', () => {
  it('reproduces every field, relation and the cockpit', () => {
    const { db } = createTestApp();
    const alice = createUser(db, 'alice@example.org');
    const bob = createUser(db, 'bob@example.org');
    seed(db, alice);

    const original = buildExport(db, alice, '1.0.0');
    // Files are linked again only for an account that has them (ADR 0078).
    ownPhoto(db, bob);
    // The file goes through JSON text exactly like a downloaded backup.
    const result = applyHortImport(db, bob, JSON.parse(JSON.stringify(original)) as ExportV1, {
      skipDuplicates: true,
    });
    expect(result).toEqual({
      created: 4,
      duplicatesSkipped: 0,
      merged: 0,
      invalidSkipped: 0,
      collectionsCreated: 4,
      tagsCreated: 3,
      tabsCreated: 2,
    });

    const all = buildExport(db, bob, '1.0.0');
    // Bob's own earlier upload of the same photo (see below) is not part of the comparison.
    const restored = { ...all, bookmarks: all.bookmarks.filter((b) => b.title !== 'own') };
    expect(original.rules).toHaveLength(2);
    expect(normalize(restored)).toEqual(normalize(original));
    // New ids everywhere: nothing of Alice's is shared.
    const originalIds = new Set(original.bookmarks.map((b) => b.id));
    expect(restored.bookmarks.some((b) => originalIds.has(b.id))).toBe(false);
  });

  it('does not link files the importing account does not have (ADR 0078)', () => {
    const { db } = createTestApp();
    const alice = createUser(db, 'alice@example.org');
    const mallory = createUser(db, 'mallory@example.org');
    seed(db, alice);
    applyHortImport(db, mallory, buildExport(db, alice, '1.0.0'), { skipDuplicates: true });
    const photo = buildExport(db, mallory, '1.0.0').bookmarks.find((b) => b.type === 'image');
    expect(photo?.title).toBe('Title of hort:file/photo');
    expect(photo?.file).toBeUndefined();
  });

  it('importing into the same account skips duplicates but keeps the cockpit links intact', () => {
    const { db } = createTestApp();
    const alice = createUser(db, 'alice@example.org');
    seed(db, alice);
    const original = buildExport(db, alice, '1.0.0');

    const result = applyHortImport(db, alice, original, { skipDuplicates: true });
    // The trashed bookmark is not a duplicate of anything visible, so it is restored again –
    // which makes "Daily" (it links to it) a different tab: it is added, the unchanged empty
    // tab is not.
    expect(result).toMatchObject({
      created: 1,
      duplicatesSkipped: 3,
      collectionsCreated: 0,
      tagsCreated: 0,
      tabsCreated: 1,
    });

    const after = buildExport(db, alice, '1.0.0');
    const appended = after.dashboard.tabs.find((t) => t.name === 'Daily' && t.sortOrder >= 2);
    const fullId = after.bookmarks.find(
      (b) => b.url === 'https://full.example/page?q=1' && b.status !== 'trashed',
    )?.id;
    expect(appended?.groups.flatMap((g) => g.items.map((i) => i.bookmarkId))).toContain(fullId);
    // Highlights on bookmarks that already existed are not repeated; the restored trashed
    // bookmark brings its own.
    expect(after.highlights).toHaveLength(3);
    // Rules are not repeated either.
    expect(after.rules).toHaveLength(2);
  });
});

describe('importing the same backup twice', () => {
  function account() {
    const { db } = createTestApp();
    const userId = createUser(db, 'carol@example.org');
    const bookmarkId = uuidv7();
    db.insert(bookmarks)
      .values({
        id: bookmarkId,
        userId,
        url: 'https://once.example/',
        normalizedUrl: normalizeUrl('https://once.example/'),
        title: 'Once',
      })
      .run();
    const tabId = uuidv7();
    db.insert(dashboardTabs).values({ id: tabId, userId, name: 'Work', sortOrder: 0 }).run();
    const groupId = uuidv7();
    db.insert(dashboardGroups)
      .values({ id: groupId, userId, tabId, name: 'Tools', column: 1, sortOrder: 0 })
      .run();
    db.insert(dashboardItems)
      .values({ id: uuidv7(), userId, groupId, bookmarkId, sortOrder: 0 })
      .run();
    return { db, userId };
  }

  it('does not double the cockpit when duplicates are skipped', () => {
    const { db, userId } = account();
    const backup = buildExport(db, userId, '1.0.0');
    expect(applyHortImport(db, userId, backup, { skipDuplicates: true }).tabsCreated).toBe(0);
    expect(buildExport(db, userId, '1.0.0').dashboard.tabs).toHaveLength(1);
  });

  it('still adds a tab that only shares the name, and everything without skipping', () => {
    const { db, userId } = account();
    const backup = buildExport(db, userId, '1.0.0');
    const renamedGroup = structuredClone(backup);
    const group = renamedGroup.dashboard.tabs[0]?.groups[0];
    if (group) group.name = 'Other tools';
    expect(applyHortImport(db, userId, renamedGroup, { skipDuplicates: true }).tabsCreated).toBe(1);
    expect(applyHortImport(db, userId, backup, { skipDuplicates: false }).tabsCreated).toBe(1);
  });
});

describe('Netscape HTML round trip (export → import)', () => {
  it('keeps everything the format can carry', () => {
    const { db, services } = createTestApp();
    const alice = createUser(db, 'alice@example.org');
    const carol = createUser(db, 'carol@example.org');
    seed(db, alice);
    const original = buildExport(db, alice, '1.0.0');

    const html = toNetscapeHtml(original, 'collections');
    applyImport(db, services.assets, carol, parseNetscapeBookmarks(html), { skipDuplicates: true });
    const restored = buildExport(db, carol, '1.0.0');

    const tagName = (data: ExportV1, id: string) => data.tags.find((t) => t.id === id)?.name;
    const paths = (data: ExportV1) => {
      const byId = new Map(data.collections.map((c) => [c.id, c]));
      const path = (id: string): string => {
        const c = byId.get(id);
        return c?.parentId ? `${path(c.parentId)}/${c.name}` : (c?.name ?? '?');
      };
      return path;
    };
    const comparable = (data: ExportV1) =>
      data.bookmarks
        // Notes and files have no address a browser could use; the format leaves them out.
        .filter((b) => b.status !== 'trashed' && !b.url.startsWith('hort:'))
        .map((b) => ({
          url: b.url,
          title: b.title || b.url,
          description: b.description,
          note: b.note,
          tags: b.tags.map((t) => tagName(data, t.tagId)).sort(),
          collections: b.collections.map((c) => paths(data)(c.collectionId)).sort(),
          // The format stores whole seconds.
          createdAt: Math.floor(Date.parse(b.createdAt) / 1000),
        }))
        .sort((a, b) => a.url.localeCompare(b.url));

    expect(comparable(restored)).toEqual(comparable(original));
    // Folder structure, including empty collections, survives as well.
    expect(restored.collections.map((c) => paths(restored)(c.id)).sort()).toEqual(
      original.collections.map((c) => paths(original)(c.id)).sort(),
    );
  });
});
