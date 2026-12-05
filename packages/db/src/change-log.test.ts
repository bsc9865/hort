import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CHANGE_LOG_TRIGGERS,
  changeLogTriggersPresent,
  pruneChangeLog,
  syncPrunedThrough,
} from './change-log.js';
import { openDatabase, type DatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import {
  bookmarkCollections,
  bookmarkTags,
  bookmarks,
  changeLog,
  collections,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  linkChecks,
  tags,
  users,
} from './schema.js';
import { eq } from 'drizzle-orm';

let handle: DatabaseHandle;
beforeEach(() => {
  handle = openDatabase(':memory:');
  runMigrations(handle.db);
});
afterEach(() => {
  handle.close();
});

const user = (email = 'ada@example.org') =>
  handle.db.insert(users).values({ email, passwordHash: 'x' }).returning().get();
const bookmark = (userId: string, url = 'https://example.org/') =>
  handle.db.insert(bookmarks).values({ userId, url, normalizedUrl: url }).returning().get();
const log = () =>
  handle.db
    .select()
    .from(changeLog)
    .orderBy(changeLog.seq)
    .all()
    .map((row) => `${row.entity}:${row.entityId}`);
const seqOf = (entityId: string) =>
  handle.db.select().from(changeLog).where(eq(changeLog.entityId, entityId)).get()?.seq;

describe('change log triggers', () => {
  it('note every change once, with the newest last', () => {
    const ada = user();
    const a = bookmark(ada.id, 'https://a.example/');
    const b = bookmark(ada.id, 'https://b.example/');
    expect(log()).toEqual([`bookmark:${a.id}`, `bookmark:${b.id}`]);
    handle.db.update(bookmarks).set({ title: 'A' }).where(eq(bookmarks.id, a.id)).run();
    expect(log()).toEqual([`bookmark:${b.id}`, `bookmark:${a.id}`]);
  });

  it('count changes of tags, collections and details as changes of the bookmark', () => {
    const ada = user();
    const a = bookmark(ada.id);
    const tag = handle.db.insert(tags).values({ userId: ada.id, name: 'x' }).returning().get();
    const collection = handle.db
      .insert(collections)
      .values({ userId: ada.id, name: 'Work' })
      .returning()
      .get();
    let before = seqOf(a.id) ?? 0;
    handle.db.insert(bookmarkTags).values({ bookmarkId: a.id, tagId: tag.id }).run();
    expect(seqOf(a.id)).toBeGreaterThan(before);
    before = seqOf(a.id) ?? 0;
    handle.db
      .insert(bookmarkCollections)
      .values({ bookmarkId: a.id, collectionId: collection.id })
      .run();
    expect(seqOf(a.id)).toBeGreaterThan(before);
    before = seqOf(a.id) ?? 0;
    handle.db
      .insert(linkChecks)
      .values({ bookmarkId: a.id, state: 'ok', checkedAt: new Date(), nextCheckAt: new Date() })
      .run();
    expect(seqOf(a.id)).toBeGreaterThan(before);
    before = seqOf(a.id) ?? 0;
    // Deleting the tag removes it from the bookmark too.
    handle.db.delete(tags).where(eq(tags.id, tag.id)).run();
    expect(seqOf(a.id)).toBeGreaterThan(before);
    expect(seqOf(tag.id)).toBeDefined();
  });

  it('track the cockpit and its links', () => {
    const ada = user();
    const a = bookmark(ada.id);
    const tab = handle.db
      .insert(dashboardTabs)
      .values({ userId: ada.id, name: 'Home' })
      .returning()
      .get();
    const group = handle.db
      .insert(dashboardGroups)
      .values({ userId: ada.id, tabId: tab.id, name: 'News' })
      .returning()
      .get();
    const item = handle.db
      .insert(dashboardItems)
      .values({ userId: ada.id, groupId: group.id, bookmarkId: a.id })
      .returning()
      .get();
    // Placing a link also changes the bookmark (its cockpit placements).
    expect(log().slice(-3).sort()).toEqual(
      [`dashboardGroup:${group.id}`, `dashboardItem:${item.id}`, `bookmark:${a.id}`].sort(),
    );
  });

  it('keep a deleted bookmark as a tombstone, without its details', () => {
    const ada = user();
    const a = bookmark(ada.id);
    const tag = handle.db.insert(tags).values({ userId: ada.id, name: 'x' }).returning().get();
    handle.db.insert(bookmarkTags).values({ bookmarkId: a.id, tagId: tag.id }).run();
    handle.db.delete(bookmarks).where(eq(bookmarks.id, a.id)).run();
    const row = handle.db.select().from(changeLog).where(eq(changeLog.entityId, a.id)).get();
    expect(row).toMatchObject({ userId: ada.id, entity: 'bookmark' });
    expect(log().at(-1)).toBe(`bookmark:${a.id}`);
  });

  it('let a person with data be deleted', () => {
    const ada = user();
    const a = bookmark(ada.id);
    const tag = handle.db.insert(tags).values({ userId: ada.id, name: 'x' }).returning().get();
    handle.db.insert(bookmarkTags).values({ bookmarkId: a.id, tagId: tag.id }).run();
    const other = user('bob@example.org');
    bookmark(other.id);
    handle.db.delete(users).where(eq(users.id, ada.id)).run();
    const left = handle.db.select().from(changeLog).all();
    expect(left.every((row) => row.userId === other.id)).toBe(true);
  });

  it('are all present after the migrations', () => {
    expect(CHANGE_LOG_TRIGGERS.length).toBe(45);
    expect(changeLogTriggersPresent(handle.db)).toBe(true);
    handle.sqlite.exec('DROP TRIGGER change_log_tags_insert');
    expect(changeLogTriggersPresent(handle.db)).toBe(false);
  });
});

describe('pruneChangeLog', () => {
  it('forgets old deletions only and remembers how far', () => {
    const ada = user();
    const kept = bookmark(ada.id, 'https://kept.example/');
    const gone = bookmark(ada.id, 'https://gone.example/');
    handle.db.delete(bookmarks).where(eq(bookmarks.id, gone.id)).run();
    const goneSeq = seqOf(gone.id) ?? 0;
    // Nothing is old enough yet.
    expect(pruneChangeLog(handle.db)).toBe(0);
    expect(syncPrunedThrough(handle.db)).toBe(0);
    const later = new Date(Date.now() + 91 * 24 * 60 * 60 * 1000);
    expect(pruneChangeLog(handle.db, later)).toBe(1);
    expect(log()).toEqual([`bookmark:${kept.id}`]);
    expect(syncPrunedThrough(handle.db)).toBe(goneSeq);
  });
});
