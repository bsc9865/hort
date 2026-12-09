import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import {
  bookmarkCollections,
  bookmarkTags,
  bookmarks,
  collections,
  sessions,
  tags,
  users,
} from './schema.js';

let handle: DatabaseHandle;

beforeEach(() => {
  handle = openDatabase(':memory:');
  runMigrations(handle.db);
});
afterEach(() => {
  handle.close();
});

function createUser(email = 'ada@example.org') {
  return handle.db.insert(users).values({ email, passwordHash: 'x' }).returning().get();
}

function createBookmark(userId: string, url = 'https://example.org/') {
  return handle.db.insert(bookmarks).values({ userId, url, normalizedUrl: url }).returning().get();
}

describe('migrations', () => {
  it('create all tables', () => {
    const rows = handle.sqlite
      .prepare(
        "select name from sqlite_master where type = 'table' and name not like '\\_\\_%' escape '\\' and name not like 'sqlite_%' and name not like 'bookmarks\\_fts\\_%' escape '\\' order by name",
      )
      .all() as { name: string }[];
    expect(rows.map((r) => r.name)).toEqual([
      'api_tokens',
      'archives',
      'assets',
      'audit_log',
      'bookmark_collections',
      'bookmark_tags',
      'bookmarks',
      'bookmarks_fts',
      'change_log',
      'collection_members',
      'collections',
      'dashboard_groups',
      'dashboard_items',
      'dashboard_tabs',
      'embeddings',
      'feed_subscription_items',
      'feed_subscriptions',
      'feeds',
      'floccus_files',
      'floccus_ids',
      'highlights',
      'idempotency_keys',
      'inbox_tokens',
      'instance_settings',
      'invites',
      'jobs',
      'link_checks',
      'page_watches',
      'reading_progress',
      'recovery_codes',
      'rules',
      'sessions',
      'shares',
      'snapshots',
      'summaries',
      'tag_suggestions',
      'tags',
      'usage_dismissals',
      'user_backups',
      'user_identities',
      'users',
      'webhook_deliveries',
      'webhooks',
    ]);
  });

  it('are idempotent', () => {
    expect(() => {
      runMigrations(handle.db);
    }).not.toThrow();
  });

  it('enable foreign keys', () => {
    expect(handle.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});

describe('users', () => {
  it('get a UUIDv7 id, defaults and timestamps', () => {
    const user = createUser();
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(user).toMatchObject({ role: 'user', locale: 'en', settings: {}, totpSecret: null });
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it('enforce unique emails', () => {
    createUser();
    expect(() => createUser()).toThrow(/UNIQUE/);
  });

  it('reject roles outside the enum', () => {
    expect(() =>
      handle.sqlite
        .prepare(
          "insert into users (id, email, password_hash, role, created_at, updated_at) values ('1', 'a@b.de', 'x', 'root', 0, 0)",
        )
        .run(),
    ).toThrow(/CHECK/);
  });
});

describe('bookmarks', () => {
  it('have sensible defaults', () => {
    const bookmark = createBookmark(createUser().id);
    expect(bookmark).toMatchObject({
      type: 'link',
      status: 'active',
      readState: 'unread',
      pinned: false,
      openCount: 0,
      title: '',
    });
  });

  it('reject invalid status values at the database level', () => {
    const user = createUser();
    expect(() =>
      handle.sqlite
        .prepare(
          `insert into bookmarks (id, user_id, url, normalized_url, status, created_at, updated_at)
           values ('b1', ?, 'u', 'u', 'deleted', 0, 0)`,
        )
        .run(user.id),
    ).toThrow(/CHECK/);
  });

  it('reject unknown users', () => {
    expect(() => createBookmark('missing-user')).toThrow(/FOREIGN KEY/);
  });
});

describe('tags', () => {
  it('are unique per user, case-insensitively', () => {
    const ada = createUser();
    const bob = createUser('bob@example.org');
    handle.db.insert(tags).values({ userId: ada.id, name: 'Rust' }).run();
    expect(() => handle.db.insert(tags).values({ userId: ada.id, name: 'rust' }).run()).toThrow(
      /UNIQUE/,
    );
    expect(() =>
      handle.db.insert(tags).values({ userId: bob.id, name: 'rust' }).run(),
    ).not.toThrow();
  });

  it('reject blank names', () => {
    const user = createUser();
    expect(() => handle.db.insert(tags).values({ userId: user.id, name: '   ' }).run()).toThrow(
      /CHECK/,
    );
  });
});

describe('collections', () => {
  it('require a smart query exactly when smart', () => {
    const user = createUser();
    expect(() =>
      handle.db.insert(collections).values({ userId: user.id, name: 'X', isSmart: true }).run(),
    ).toThrow(/CHECK/);
    expect(() =>
      handle.db
        .insert(collections)
        .values({ userId: user.id, name: 'Unread', isSmart: true, smartQuery: 'is:unread' })
        .run(),
    ).not.toThrow();
  });
});

describe('cascades', () => {
  it('deleting a user removes all their data', () => {
    const user = createUser();
    const bookmark = createBookmark(user.id);
    const tag = handle.db.insert(tags).values({ userId: user.id, name: 'a' }).returning().get();
    const collection = handle.db
      .insert(collections)
      .values({ userId: user.id, name: 'c' })
      .returning()
      .get();
    handle.db.insert(bookmarkTags).values({ bookmarkId: bookmark.id, tagId: tag.id }).run();
    handle.db
      .insert(bookmarkCollections)
      .values({ bookmarkId: bookmark.id, collectionId: collection.id })
      .run();
    handle.db
      .insert(sessions)
      .values({ id: 'hash', userId: user.id, expiresAt: new Date(Date.now() + 1000) })
      .run();

    handle.db.delete(users).where(eq(users.id, user.id)).run();

    for (const table of [
      bookmarks,
      tags,
      collections,
      bookmarkTags,
      bookmarkCollections,
      sessions,
    ]) {
      expect(handle.db.select().from(table).all()).toHaveLength(0);
    }
  });

  it('deleting a parent tag keeps children as top-level tags', () => {
    const user = createUser();
    const parent = handle.db
      .insert(tags)
      .values({ userId: user.id, name: 'dev' })
      .returning()
      .get();
    const child = handle.db
      .insert(tags)
      .values({ userId: user.id, name: 'rust', parentId: parent.id })
      .returning()
      .get();
    handle.db.delete(tags).where(eq(tags.id, parent.id)).run();
    expect(handle.db.select().from(tags).where(eq(tags.id, child.id)).get()?.parentId).toBeNull();
  });

  it('deleting a bookmark removes its tag and collection links but not the tags', () => {
    const user = createUser();
    const bookmark = createBookmark(user.id);
    const tag = handle.db.insert(tags).values({ userId: user.id, name: 'a' }).returning().get();
    handle.db.insert(bookmarkTags).values({ bookmarkId: bookmark.id, tagId: tag.id }).run();
    handle.db.delete(bookmarks).where(eq(bookmarks.id, bookmark.id)).run();
    expect(handle.db.select().from(bookmarkTags).all()).toHaveLength(0);
    expect(handle.db.select().from(tags).all()).toHaveLength(1);
  });
});
