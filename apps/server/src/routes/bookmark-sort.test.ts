import { bookmarks, eq } from '@hort/db';
import { bookmarkListResponseSchema, type BookmarkSort } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const add = async (url: string, title: string) =>
    ((await (await client.post('/api/bookmarks', { url, title })).json()) as { id: string }).id;
  const open = async (id: string, times: number) => {
    for (let i = 0; i < times; i++) await client.post(`/api/bookmarks/${id}/opened`, {});
  };
  /** Every title of a listing in the given order, fetched in pages of `limit`. */
  const titles = async (sort: BookmarkSort, limit = 2, extra = '') => {
    const out: string[] = [];
    let cursor: string | null = null;
    do {
      const query = `/api/bookmarks?sort=${sort}&limit=${String(limit)}${extra}${
        cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      }`;
      const page = bookmarkListResponseSchema.parse(await (await client.get(query)).json());
      out.push(...page.items.map((item) => item.title));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  };
  return { ...ctx, client, add, open, titles };
}

describe('sorting a listing (ADR 0106)', () => {
  it('orders by date, title, website and use – stable across pages', async () => {
    const { add, open, titles, db } = await setup();
    const zebra = await add('https://www.zoo.example/zebra', 'Zebra');
    const apple = await add('https://fruit.example/apple', 'apple');
    const mango = await add('https://fruit.example/mango', 'Mango');
    await add('https://beta.example/', '');
    const kiwi = await add('https://fruit.example/kiwi', 'Kiwi');
    await open(mango, 3);
    await open(zebra, 1);
    await open(kiwi, 3);
    await open(apple, 1);

    const untitled = 'https://beta.example/';
    const newest = await titles('newest');
    expect(newest).toEqual(
      ['Kiwi', untitled, 'Mango', 'apple', 'Zebra'].map((t) => (t === untitled ? '' : t)),
    );
    expect(await titles('oldest')).toEqual([...newest].reverse());
    // Case does not matter; an untitled bookmark sorts by its address.
    expect(await titles('title')).toEqual(['apple', '', 'Kiwi', 'Mango', 'Zebra']);
    // By website (no "www."), then by path.
    expect(await titles('site')).toEqual(['', 'apple', 'Kiwi', 'Mango', 'Zebra']);
    // Equal counts: the newer one first; never opened last.
    expect(await titles('mostOpened')).toEqual(['Kiwi', 'Mango', 'apple', 'Zebra', '']);
    // Opens within one second look alike: give them distinct times.
    const at = (id: string, minutes: number) =>
      db
        .update(bookmarks)
        .set({ lastOpenedAt: new Date(Date.UTC(2026, 11, 1, 12, minutes)) })
        .where(eq(bookmarks.id, id))
        .run();
    at(mango, 1);
    at(zebra, 4);
    at(kiwi, 2);
    at(apple, 3);
    expect(await titles('lastOpened')).toEqual(['Zebra', 'apple', 'Kiwi', 'Mango', '']);
    // One big page gives the same order as small ones.
    expect(await titles('mostOpened', 50)).toEqual(await titles('mostOpened', 1));
  });

  it('sorts inside a collection and keeps newest-first cursors working', async () => {
    const { client, add, titles } = await setup();
    const { id } = (await (await client.post('/api/collections', { name: 'Fruit' })).json()) as {
      id: string;
    };
    for (const name of ['Cherry', 'Banana', 'Apple']) {
      const bookmark = await add(`https://fruit.example/${name}`, name);
      await client.patch(`/api/bookmarks/${bookmark}`, { collectionIds: [id] });
    }
    await add('https://other.example/', 'Outside');
    expect(await titles('title', 2, `&collectionId=${id}`)).toEqual(['Apple', 'Banana', 'Cherry']);
    // Without a sort, the old plain-id cursor still pages newest first.
    const first = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks?limit=1')).json(),
    );
    expect(first.nextCursor).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses a broken cursor and an unknown order', async () => {
    const { client } = await setup();
    await expectApiError(
      await client.get('/api/bookmarks?sort=title&cursor=not-a-cursor'),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(await client.get('/api/bookmarks?sort=random'), 400, 'VALIDATION_FAILED');
  });
});

describe('remembered views (ADR 0106)', () => {
  it('keeps the general view and the views of collections in the account', async () => {
    const { client } = await setup();
    const saved = (await (
      await client.patch('/api/settings', {
        libraryView: { layout: 'cards', sort: 'mostOpened' },
        collectionViews: { c1: { sort: 'title' }, c2: { layout: 'moodboard' } },
      })
    ).json()) as { libraryView: unknown; collectionViews: unknown };
    expect(saved.libraryView).toEqual({ layout: 'cards', sort: 'mostOpened' });
    expect(saved.collectionViews).toEqual({ c1: { sort: 'title' }, c2: { layout: 'moodboard' } });
    // "Apply to all": the map is replaced as a whole.
    const applied = (await (
      await client.patch('/api/settings', { collectionViews: {} })
    ).json()) as { collectionViews: unknown };
    expect(applied.collectionViews).toEqual({});
    await expectApiError(
      await client.patch('/api/settings', { libraryView: { sort: 'random' } }),
      400,
      'VALIDATION_FAILED',
    );
  });
});
