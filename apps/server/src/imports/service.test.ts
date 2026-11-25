import {
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  collections,
  eq,
  jobs,
  tags,
  users,
} from '@hort/db';
import { parseNetscapeBookmarks } from '@hort/importers';
import { describe, expect, it } from 'vitest';
import { collectionPaths } from '../bookmarks/relations.js';
import { largeExport, SAMPLE_EXPORT } from '../test/bookmark-files.js';
import { createTestApp } from '../test/harness.js';
import { IMPORT_JOB_PRIORITY, applyImport } from './service.js';

function setup() {
  const ctx = createTestApp();
  const userId = ctx.db
    .insert(users)
    .values({ email: 'a@b.de', passwordHash: 'x' })
    .returning()
    .get().id;
  const run = (html = SAMPLE_EXPORT, skipDuplicates = true) =>
    applyImport(ctx.db, ctx.services.assets, userId, parseNetscapeBookmarks(html), {
      skipDuplicates,
    });
  return { ...ctx, userId, run };
}

describe('applyImport', () => {
  it('creates bookmarks, nested collections and tags', () => {
    const { db, userId, run } = setup();
    expect(run()).toEqual({
      created: 3,
      duplicatesSkipped: 0,
      merged: 1,
      invalidSkipped: 1,
      collectionsCreated: 4,
      tagsCreated: 3,
      tabsCreated: 0,
    });
    expect([...collectionPaths(db, userId).values()].sort()).toEqual([
      'Private',
      'Work',
      'Work / Empty group',
      'Work / Tools',
    ]);
    // "dev" and "DEV" are the same tag; the first spelling wins.
    expect(
      db
        .select({ name: tags.name })
        .from(tags)
        .all()
        .map((t) => t.name)
        .sort(),
    ).toEqual(['Daily Use', 'dev', 'shared']);
  });

  it('merges the same URL from several folders into one bookmark', () => {
    const { db, run } = setup();
    run();
    const shared = db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.normalizedUrl, 'https://shared.example/page'))
      .all();
    expect(shared).toHaveLength(1);
    const id = shared[0]?.id ?? '';
    expect(
      db.select().from(bookmarkCollections).where(eq(bookmarkCollections.bookmarkId, id)).all(),
    ).toHaveLength(2);
    expect(
      db.select().from(bookmarkTags).where(eq(bookmarkTags.bookmarkId, id)).all(),
    ).toHaveLength(2);
    // Earliest date of all occurrences, first title.
    expect(shared[0]).toMatchObject({ title: 'Shared', source: 'import' });
    expect(shared[0]?.createdAt.toISOString()).toBe('2017-07-14T02:40:00.000Z');
  });

  it('keeps notes, dates and embedded favicons', () => {
    const { db, run } = setup();
    run();
    const tools = db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.url, 'https://tools.example/'))
      .get();
    expect(tools).toMatchObject({ note: 'My note', metadataState: 'pending' });
    expect(tools?.createdAt.toISOString()).toBe('2020-09-13T12:26:40.000Z');
    const withIcon = db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.url, 'https://icon.example/'))
      .get();
    expect(withIcon?.faviconAssetId).toMatch(/^[0-9a-f]{64}$/);
  });

  it('queues metadata jobs at low priority', () => {
    const { db, run } = setup();
    run();
    const queued = db.select().from(jobs).all();
    expect(queued).toHaveLength(3);
    expect(queued.every((job) => job.priority === IMPORT_JOB_PRIORITY)).toBe(true);
  });

  it('re-importing skips duplicates and reuses collections and tags', () => {
    const { db, run } = setup();
    run();
    expect(run()).toMatchObject({
      created: 0,
      duplicatesSkipped: 3,
      collectionsCreated: 0,
      tagsCreated: 0,
    });
    expect(db.select().from(collections).all()).toHaveLength(4);
  });

  it('can import duplicates on request', () => {
    const { db, run } = setup();
    run();
    expect(run(SAMPLE_EXPORT, false)).toMatchObject({ created: 3, duplicatesSkipped: 0 });
    expect(db.select().from(bookmarks).all()).toHaveLength(6);
  });

  it('orders imported bookmarks by their original date', () => {
    const { db, run } = setup();
    run();
    const ordered = db
      .select({ title: bookmarks.title })
      .from(bookmarks)
      .orderBy(bookmarks.id)
      .all();
    expect(ordered.map((b) => b.title)).toEqual(['Shared', 'Tools', 'With icon']);
  });

  it('meets the performance budget: 10,000 bookmarks in under 30 s', () => {
    const { db, run } = setup();
    const html = largeExport(10_000);
    const started = performance.now();
    const result = run(html);
    const elapsed = performance.now() - started;
    expect(result.created).toBe(10_000);
    expect(db.select().from(bookmarks).all()).toHaveLength(10_000);
    expect(elapsed).toBeLessThan(30_000);
    console.info(`Imported 10,000 bookmarks in ${String(Math.round(elapsed))} ms`);
  }, 60_000);
});
