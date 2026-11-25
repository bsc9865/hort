import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import { bookmarks, bookmarkTags, tags, users } from './schema.js';
import { ensureSearchIndex } from './search-index.js';

let handle: DatabaseHandle;
let userId: string;

beforeEach(() => {
  handle = openDatabase(':memory:');
  runMigrations(handle.db);
  userId = handle.db
    .insert(users)
    .values({ email: 'a@b.de', passwordHash: 'x' })
    .returning()
    .get().id;
});
afterEach(() => {
  handle.close();
});

const indexed = (bookmarkId: string) =>
  handle.sqlite
    .prepare(
      'SELECT f.title, f.tags, f.url, f.description, f.note FROM bookmarks_fts f JOIN bookmarks b ON b.rowid = f.rowid WHERE b.id = ?',
    )
    .get(bookmarkId) as
    { title: string; tags: string; url: string; description: string; note: string } | undefined;

const matches = (query: string) =>
  (
    handle.sqlite
      .prepare('SELECT count(*) AS n FROM bookmarks_fts WHERE bookmarks_fts MATCH ?')
      .get(query) as { n: number }
  ).n;

function addBookmark(title = 'Rust Book', url = 'https://doc.rust-lang.org/book/') {
  return handle.db
    .insert(bookmarks)
    .values({
      userId,
      url,
      normalizedUrl: url,
      title,
      description: 'The Rust programming language',
      note: 'Read **soon**',
    })
    .returning()
    .get().id;
}

describe('search index triggers', () => {
  it('indexes new bookmarks', () => {
    const id = addBookmark();
    expect(indexed(id)).toMatchObject({ title: 'Rust Book', tags: '', note: 'Read **soon**' });
    expect(matches('"rust"*')).toBe(1);
    expect(matches('"programm"*')).toBe(1);
  });

  it('folds accents and umlauts', () => {
    addBookmark('Café Müller', 'https://cafe.example/');
    expect(matches('"cafe"')).toBe(1);
    expect(matches('"muller"')).toBe(1);
  });

  it('follows updates of text fields', () => {
    const id = addBookmark();
    handle.db
      .update(bookmarks)
      .set({ title: 'Go Book', url: 'https://go.dev/' })
      .where(eq(bookmarks.id, id))
      .run();
    expect(matches('title:"rust"')).toBe(0);
    expect(matches('title:"go"')).toBe(1);
    expect(indexed(id)?.url).toBe('https://go.dev/');
  });

  it('follows tag links and tag renames', () => {
    const id = addBookmark();
    const tag = handle.db.insert(tags).values({ userId, name: 'mail client' }).returning().get().id;
    const other = handle.db.insert(tags).values({ userId, name: 'daily' }).returning().get().id;
    handle.db.insert(bookmarkTags).values({ bookmarkId: id, tagId: tag }).run();
    handle.db.insert(bookmarkTags).values({ bookmarkId: id, tagId: other }).run();
    expect(indexed(id)?.tags.split(' , ').sort()).toEqual(['daily', 'mail client']);

    handle.db.update(tags).set({ name: 'email' }).where(eq(tags.id, tag)).run();
    expect(indexed(id)?.tags.split(' , ').sort()).toEqual(['daily', 'email']);

    handle.db.delete(bookmarkTags).where(eq(bookmarkTags.tagId, other)).run();
    expect(indexed(id)?.tags).toBe('email');
    // Deleting a tag cascades to the link and updates the index.
    handle.db.delete(tags).where(eq(tags.id, tag)).run();
    expect(indexed(id)?.tags).toBe('');
  });

  it('removes deleted bookmarks, also through cascades', () => {
    addBookmark();
    expect(matches('"rust"*')).toBe(1);
    handle.db.delete(users).where(eq(users.id, userId)).run();
    expect(matches('"rust"*')).toBe(0);
    expect(
      (handle.sqlite.prepare('SELECT count(*) AS n FROM bookmarks_fts').get() as { n: number }).n,
    ).toBe(0);
  });
});

describe('ensureSearchIndex', () => {
  it('reports the triggers and rebuilds a drifted index', () => {
    addBookmark();
    expect(ensureSearchIndex(handle.db)).toEqual({ triggersPresent: true, rebuilt: false });
    handle.sqlite.exec('DELETE FROM bookmarks_fts');
    expect(ensureSearchIndex(handle.db)).toEqual({ triggersPresent: true, rebuilt: true });
    expect(matches('"rust"*')).toBe(1);
  });
});
