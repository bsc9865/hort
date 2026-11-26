import {
  bookmarkSchema,
  collectionSummarySchema,
  dashboardGroupSchema,
  dashboardSchema,
  dashboardTabSchema,
  duplicateListResponseSchema,
  mergeResponseSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { mergeNotes, NOTE_SEPARATOR } from '../bookmarks/duplicates.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const save = async (url: string, extra: Record<string, unknown> = {}) =>
    bookmarkSchema.parse(await (await client.post('/api/bookmarks', { url, ...extra })).json());
  const duplicates = async () =>
    duplicateListResponseSchema.parse(await (await client.get('/api/bookmarks/duplicates')).json());
  const merge = async (keepId: string, mergeIds: string[]) => {
    const res = await client.post('/api/bookmarks/merge', { keepId, mergeIds });
    expect(res.status).toBe(200);
    return mergeResponseSchema.parse(await res.json());
  };
  return { ...ctx, client, save, duplicates, merge };
}

describe('duplicates', () => {
  it('groups bookmarks by normalized address, ignoring the trash', async () => {
    const { client, save, duplicates } = await setup();
    const a = await save('https://example.org/page');
    const b = await save('http://www.example.org/page/?utm_source=x#top');
    await save('https://example.org/other');
    const trashed = await save('https://example.org/other/');
    await client.delete(`/api/bookmarks/${trashed.id}`);

    const result = await duplicates();
    expect(result.totalGroups).toBe(1);
    expect(result.groups[0]?.items.map((item) => item.id)).toEqual([a.id, b.id]);
    expect(result.groups[0]?.suggestedKeepId).toBe(a.id);
  });

  it('suggests the bookmark with more data, e.g. tags', async () => {
    const { save, duplicates } = await setup();
    await save('https://example.org/');
    const tagged = await save('https://example.org', { tags: ['x'] });
    expect((await duplicates()).groups[0]?.suggestedKeepId).toBe(tagged.id);
  });

  it("does not mix other users' bookmarks", async () => {
    const { app, db, save, duplicates } = await setup();
    await save('https://example.org/');
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await bob.post('/api/bookmarks', { url: 'https://example.org/' });
    expect((await duplicates()).totalGroups).toBe(0);
  });
});

describe('merge', () => {
  it('combines tags, collections, notes and fields; the others go to the trash', async () => {
    const { client, save, merge, duplicates } = await setup();
    const work = collectionSummarySchema.parse(
      await (await client.post('/api/collections', { name: 'Work', parentId: null })).json(),
    );
    const old = await save('https://example.org/', {
      title: 'Old title',
      tags: ['a'],
      note: 'first note',
      status: 'catalog',
    });
    const keep = await save('https://example.org', {
      description: 'kept description',
      tags: ['b'],
      note: 'second note',
    });
    const third = await save('https://www.example.org/', {
      tags: ['A', 'c'],
      collectionIds: [work.id],
      note: 'first note',
    });

    const result = await merge(keep.id, [old.id, third.id]);
    expect(result.merged).toBe(2);
    const merged = result.bookmark;
    expect(merged.id).toBe(keep.id);
    expect(merged.title).toBe('Old title');
    expect(merged.description).toBe('kept description');
    expect(merged.tags).toEqual(['a', 'b', 'c']);
    expect(merged.collectionPaths).toEqual(['Work']);
    expect(merged.note).toBe(`second note${NOTE_SEPARATOR}first note`);
    expect(merged.status).toBe('active');
    expect(merged.createdAt).toBe(old.createdAt);

    for (const id of [old.id, third.id]) {
      const gone = bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json());
      expect(gone.status).toBe('trashed');
    }
    expect((await duplicates()).totalGroups).toBe(0);
  });

  it('moves cockpit places to the kept bookmark without placing it twice', async () => {
    const { client, save, merge } = await setup();
    const tab = dashboardTabSchema.parse(
      await (await client.post('/api/dashboard/tabs', { name: 'Tab' })).json(),
    );
    const group = async (name: string) =>
      dashboardGroupSchema.parse(
        await (await client.post('/api/dashboard/groups', { tabId: tab.id, name })).json(),
      );
    const one = await group('One');
    const two = await group('Two');
    const keep = await save('https://example.org/');
    const copy = await save('https://example.org');
    await client.post('/api/dashboard/items', { groupId: one.id, bookmarkId: keep.id });
    await client.post('/api/dashboard/items', { groupId: one.id, bookmarkId: copy.id });
    await client.post('/api/dashboard/items', { groupId: two.id, bookmarkId: copy.id });

    const { bookmark } = await merge(keep.id, [copy.id]);
    expect(bookmark.cockpitPlacements.map((place) => place.groupName).sort()).toEqual([
      'One',
      'Two',
    ]);
    const cockpit = dashboardSchema.parse(await (await client.get('/api/dashboard')).json());
    const ids = cockpit.tabs[0]?.groups.map((g) => g.items.map((item) => item.bookmark.id));
    expect(ids).toEqual([[keep.id], [keep.id]]);
  });

  it('rejects trashed, foreign or repeated ids', async () => {
    const { app, db, client, save } = await setup();
    const keep = await save('https://example.org/');
    const trashed = await save('https://example.org');
    await client.delete(`/api/bookmarks/${trashed.id}`);
    await expectApiError(
      await client.post('/api/bookmarks/merge', { keepId: keep.id, mergeIds: [trashed.id] }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await client.post('/api/bookmarks/merge', { keepId: keep.id, mergeIds: [keep.id] }),
      400,
      'VALIDATION_FAILED',
    );
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    const bobs = bookmarkSchema.parse(
      await (await bob.post('/api/bookmarks', { url: 'https://example.org/' })).json(),
    );
    await expectApiError(
      await client.post('/api/bookmarks/merge', { keepId: keep.id, mergeIds: [bobs.id] }),
      404,
      'NOT_FOUND',
    );
  });
});

describe('mergeNotes', () => {
  it('drops empty and repeated notes and stays within the limit', () => {
    expect(mergeNotes(['a', ' ', 'b', 'a '])).toBe(`a${NOTE_SEPARATOR}b`);
    expect(mergeNotes(['x'.repeat(100_000), 'y'])).toBe('x'.repeat(100_000));
  });
});
