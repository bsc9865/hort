import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './client.js';
import { MIGRATIONS_FOLDER, runMigrations } from './migrate.js';
import { ensureSearchIndex, rebuildSearchIndex } from './search-index.js';

interface Journal {
  entries: { idx: number; tag: string }[];
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Copy of the migrations folder containing only the first `count` migrations. */
function migrationsUpTo(count: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'hort-migrations-'));
  cleanups.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
  const journalPath = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as Journal;
  journal.entries = journal.entries.slice(0, count);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

function open(): DatabaseHandle {
  const handle = openDatabase(':memory:');
  cleanups.push(handle.close);
  return handle;
}

describe('migration upgrades keep existing data', () => {
  it('0002 (bookmarks table rebuild) preserves bookmarks and their tag/collection links', () => {
    const { db, sqlite } = open();
    runMigrations(db, migrationsUpTo(2));

    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into bookmarks (id, user_id, url, normalized_url, title, created_at, updated_at)
        values ('b1', 'u1', 'https://example.org/', 'https://example.org/', 'Example', 0, 0);
      insert into tags (id, user_id, name, created_at, updated_at) values ('t1', 'u1', 'dev', 0, 0);
      insert into bookmark_tags (bookmark_id, tag_id, created_at) values ('b1', 't1', 0);
      insert into collections (id, user_id, name, created_at, updated_at) values ('c1', 'u1', 'Read', 0, 0);
      insert into bookmark_collections (bookmark_id, collection_id, created_at) values ('b1', 'c1', 0);
    `);

    runMigrations(db);

    expect(sqlite.prepare('select title, metadata_state from bookmarks').get()).toEqual({
      title: 'Example',
      metadata_state: 'done',
    });
    expect(sqlite.prepare('select count(*) as n from bookmark_tags').get()).toEqual({ n: 1 });
    expect(sqlite.prepare('select count(*) as n from bookmark_collections').get()).toEqual({
      n: 1,
    });
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('0005 (dashboard_groups rebuild) keeps groups and their links', () => {
    const { db, sqlite } = open();
    runMigrations(db, migrationsUpTo(5));
    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into bookmarks (id, user_id, url, normalized_url, created_at, updated_at)
        values ('b1', 'u1', 'https://example.org/', 'https://example.org/', 0, 0);
      insert into dashboard_tabs (id, user_id, name, created_at, updated_at) values ('t1', 'u1', 'Tab', 0, 0);
      insert into dashboard_groups (id, user_id, tab_id, name, "column", sort_order, created_at, updated_at)
        values ('g1', 'u1', 't1', 'Group', 2, 3, 0, 0);
      insert into dashboard_items (id, user_id, group_id, bookmark_id, created_at) values ('i1', 'u1', 'g1', 'b1', 0);
    `);

    runMigrations(db);

    expect(
      sqlite.prepare('select "column", sort_order, sort_mode from dashboard_groups').get(),
    ).toEqual({
      column: 2,
      sort_order: 3,
      sort_mode: 'manual',
    });
    expect(sqlite.prepare('select count(*) as n from dashboard_items').get()).toEqual({ n: 1 });
    expect(() =>
      sqlite.prepare("update dashboard_groups set sort_mode = 'random' where id = 'g1'").run(),
    ).toThrow(/CHECK/);
  });

  it('0006 (search index) indexes existing bookmarks with their tags', () => {
    const { db, sqlite } = open();
    runMigrations(db, migrationsUpTo(6));
    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into bookmarks (id, user_id, url, normalized_url, title, created_at, updated_at)
        values ('b1', 'u1', 'https://example.org/', 'https://example.org/', 'Funkgerät Übersicht', 0, 0);
      insert into tags (id, user_id, name, created_at, updated_at) values ('t1', 'u1', 'ham radio', 0, 0);
      insert into bookmark_tags (bookmark_id, tag_id, created_at) values ('b1', 't1', 0);
    `);

    runMigrations(db);

    const match = (query: string) =>
      (
        sqlite
          .prepare('select count(*) as n from bookmarks_fts where bookmarks_fts match ?')
          .get(query) as {
          n: number;
        }
      ).n;
    expect(match('"funkger"*')).toBe(1);
    expect(match('tags:"radio"')).toBe(1);
    expect(match('"ubersicht"')).toBe(1);
  });

  it('0013 (archive search) indexes the text of existing archives and keeps syncing', () => {
    const { db, sqlite } = open();
    runMigrations(db, migrationsUpTo(13));
    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into bookmarks (id, user_id, url, normalized_url, title, created_at, updated_at)
        values ('b1', 'u1', 'https://example.org/', 'https://example.org/', 'Plain title', 0, 0);
      insert into snapshots (id, bookmark_id, kind, file, mime_type, size, content_hash, text, created_at)
        values ('s1', 'b1', 'html', 'aa/x.html', 'text/html', 1, 'x', 'all about lighthouses', 0);
    `);

    runMigrations(db);

    const match = (query: string) =>
      (
        sqlite
          .prepare('select count(*) as n from bookmarks_fts where bookmarks_fts match ?')
          .get(query) as { n: number }
      ).n;
    expect(match('content:"lighthouses"')).toBe(1);
    expect(match('"plain"*')).toBe(1);
    sqlite.exec(`
      delete from snapshots where id = 's1';
      insert into snapshots (id, bookmark_id, kind, file, mime_type, size, content_hash, text, created_at)
        values ('s2', 'b1', 'html', 'aa/y.html', 'text/html', 1, 'y', 'now about windmills', 0);
    `);
    expect(match('"lighthouses"')).toBe(0);
    expect(match('"windmills"')).toBe(1);
  });

  it('0015 (audit_log rebuild) keeps undo entries and allows tag operations', () => {
    const { db, sqlite } = open();
    runMigrations(db, migrationsUpTo(15));
    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into audit_log (id, user_id, action, params, snapshot, affected, created_at)
        values ('a1', 'u1', 'trash', '{}', '[]', 2, 5);
    `);

    runMigrations(db);

    expect(sqlite.prepare('select action, affected, created_at from audit_log').all()).toEqual([
      { action: 'trash', affected: 2, created_at: 5 },
    ]);
    const insert = (id: string, action: string) =>
      sqlite
        .prepare(
          "insert into audit_log (id, user_id, action, snapshot, created_at) values (?, 'u1', ?, '{}', 0)",
        )
        .run(id, action);
    expect(() => insert('a2', 'mergeTags')).not.toThrow();
    expect(() => insert('a3', 'deleteTag')).not.toThrow();
    expect(() => insert('a4', 'renameEverything')).toThrow(/CHECK/);
    sqlite.exec("delete from users where id = 'u1'");
    expect(sqlite.prepare('select count(*) as n from audit_log').get()).toEqual({ n: 0 });
  });

  it('0039 (audit_log rebuild) keeps undo entries and allows bulk read state and cockpit', () => {
    const { db, sqlite } = open();
    runMigrations(db, migrationsUpTo(39));
    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into audit_log (id, user_id, action, params, snapshot, affected, created_at)
        values ('a1', 'u1', 'runRule', '{}', '[]', 3, 7);
    `);

    runMigrations(db);

    expect(sqlite.prepare('select action, affected, created_at from audit_log').all()).toEqual([
      { action: 'runRule', affected: 3, created_at: 7 },
    ]);
    const insert = (id: string, action: string) =>
      sqlite
        .prepare(
          "insert into audit_log (id, user_id, action, snapshot, created_at) values (?, 'u1', ?, '{}', 0)",
        )
        .run(id, action);
    expect(() => insert('a2', 'setReadState')).not.toThrow();
    expect(() => insert('a3', 'addToGroup')).not.toThrow();
    expect(() => insert('a4', 'renameEverything')).toThrow(/CHECK/);
  });

  it('constraints still work after the rebuild', () => {
    const { db, sqlite } = open();
    runMigrations(db);
    sqlite.exec(
      "insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0)",
    );
    const insert = (status: string) =>
      sqlite
        .prepare(
          `insert into bookmarks (id, user_id, url, normalized_url, status, created_at, updated_at)
           values (?, 'u1', 'u', 'u', ?, 0, 0)`,
        )
        .run(`b-${status}`, status);
    expect(() => insert('active')).not.toThrow();
    expect(() => insert('deleted')).toThrow(/CHECK/);
    expect(() =>
      sqlite
        .prepare(
          "insert into bookmarks (id, user_id, url, normalized_url, created_at, updated_at) values ('x', 'nobody', 'u', 'u', 0, 0)",
        )
        .run(),
    ).toThrow(/FOREIGN KEY/);
  });
});

describe('upgrading from the first release of the schema', () => {
  it('applies every migration, one by one, to a database with data and keeps it consistent', () => {
    const { db, sqlite } = open();
    const total = (
      JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8')) as Journal
    ).entries.length;
    runMigrations(db, migrationsUpTo(2));
    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into bookmarks (id, user_id, url, normalized_url, title, description, note, created_at, updated_at)
        values ('b1', 'u1', 'https://example.org/', 'https://example.org/', 'Zebrafish study', 'old', '# note', 0, 0),
               ('b2', 'u1', 'https://other.example/', 'https://other.example/', 'Other', '', '', 1, 1);
      insert into tags (id, user_id, name, created_at, updated_at) values ('t1', 'u1', 'biology', 0, 0);
      insert into bookmark_tags (bookmark_id, tag_id, created_at) values ('b1', 't1', 0);
      insert into collections (id, user_id, name, created_at, updated_at) values ('c1', 'u1', 'Read', 0, 0);
      insert into bookmark_collections (bookmark_id, collection_id, created_at) values ('b1', 'c1', 0);
    `);

    for (let count = 3; count <= total; count += 1) {
      runMigrations(db, migrationsUpTo(count));
      expect(sqlite.pragma('integrity_check', { simple: true }), `after ${String(count)}`).toBe(
        'ok',
      );
      expect(sqlite.pragma('foreign_key_check'), `after ${String(count)}`).toEqual([]);
    }

    expect(sqlite.prepare('select count(*) as n from bookmarks').get()).toEqual({ n: 2 });
    expect(sqlite.prepare('select count(*) as n from bookmarks_fts').get()).toEqual({ n: 2 });
    const match = (query: string) =>
      (
        sqlite
          .prepare('select count(*) as n from bookmarks_fts where bookmarks_fts match ?')
          .get(query) as { n: number }
      ).n;
    expect(match('"zebrafish"')).toBe(1);
    expect(match('tags:"biology"')).toBe(1);
    expect(ensureSearchIndex(db)).toEqual({ triggersPresent: true, rebuilt: false });
    // The links survived every table rebuild.
    expect(sqlite.prepare('select count(*) as n from bookmark_tags').get()).toEqual({ n: 1 });
    expect(sqlite.prepare('select count(*) as n from bookmark_collections').get()).toEqual({
      n: 1,
    });
  });

  it('a rebuilt search index keeps the text of uploaded PDFs', () => {
    const { db, sqlite } = open();
    runMigrations(db);
    sqlite.exec(`
      insert into users (id, email, password_hash, created_at, updated_at) values ('u1', 'a@b.de', 'x', 0, 0);
      insert into bookmarks (id, user_id, url, normalized_url, title, type, created_at, updated_at)
        values ('p1', 'u1', 'hort:file/p1', 'hort:file/p1', 'paper.pdf', 'pdf', 0, 0);
      update bookmarks set file_text = 'about axolotl regeneration' where id = 'p1';
    `);
    rebuildSearchIndex(db);
    expect(
      sqlite
        .prepare('select count(*) as n from bookmarks_fts where bookmarks_fts match \'"axolotl"\'')
        .get(),
    ).toEqual({ n: 1 });
  });
});
