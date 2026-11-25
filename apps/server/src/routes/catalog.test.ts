import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  dashboardGroupSchema,
  dashboardItemSchema,
  dashboardSchema,
  dashboardTabSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { createClient, createTestApp } from '../test/harness.js';

async function cockpitWithLinks() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const tab = dashboardTabSchema.parse(
    await (await client.post('/api/dashboard/tabs', { name: 'Funk' })).json(),
  );
  const group = dashboardGroupSchema.parse(
    await (await client.post('/api/dashboard/groups', { tabId: tab.id, name: 'Händler' })).json(),
  );
  const add = async (title: string) =>
    dashboardItemSchema.parse(
      await (
        await client.post('/api/dashboard/items', {
          groupId: group.id,
          url: `https://${title}.example/`,
          title,
        })
      ).json(),
    );
  const links = [await add('first'), await add('second'), await add('third')];
  const cockpitTitles = async () =>
    dashboardSchema
      .parse(await (await client.get('/api/dashboard')).json())
      .tabs[0]?.groups[0]?.items.map((i) => i.bookmark.title);
  const list = async (query: string) =>
    bookmarkListResponseSchema
      .parse(await (await client.get(`/api/bookmarks?${query}`)).json())
      .items.map((b) => b.title);
  return { ...ctx, client, tab, group, links, cockpitTitles, list };
}

describe('catalog', () => {
  it('hides a catalog bookmark in the cockpit and restores it at its old position', async () => {
    const { client, links, cockpitTitles } = await cockpitWithLinks();
    const second = links[1]?.bookmark.id ?? '';
    await client.patch(`/api/bookmarks/${second}`, { status: 'catalog' });
    expect(await cockpitTitles()).toEqual(['first', 'third']);

    await client.patch(`/api/bookmarks/${second}`, { status: 'active' });
    expect(await cockpitTitles()).toEqual(['first', 'second', 'third']);
  });

  it('reports where a bookmark sits in the cockpit, also while it is in the catalog', async () => {
    const { client, links, tab, group } = await cockpitWithLinks();
    const id = links[0]?.bookmark.id ?? '';
    await client.patch(`/api/bookmarks/${id}`, { status: 'catalog' });
    const bookmark = bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json());
    expect(bookmark.cockpitPlacements).toEqual([
      { tabId: tab.id, tabName: 'Funk', groupId: group.id, groupName: 'Händler' },
    ]);
  });

  it('placing a catalog bookmark in the cockpit activates it', async () => {
    const { client, group, cockpitTitles } = await cockpitWithLinks();
    const saved = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', {
          url: 'https://parked.example/',
          title: 'parked',
          status: 'catalog',
        })
      ).json(),
    );
    await client.post('/api/dashboard/items', { groupId: group.id, bookmarkId: saved.id });
    const after = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${saved.id}`)).json(),
    );
    expect(after.status).toBe('active');
    expect(await cockpitTitles()).toContain('parked');
  });

  it('the same happens when the URL of a catalog bookmark is added again', async () => {
    const { client, group } = await cockpitWithLinks();
    const saved = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: 'https://again.example/', status: 'catalog' })
      ).json(),
    );
    await client.post('/api/dashboard/items', {
      groupId: group.id,
      url: 'https://www.again.example/',
    });
    expect(
      bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${saved.id}`)).json()).status,
    ).toBe('active');
  });

  it('separates the library and catalog views; search covers both', async () => {
    const { client, links, list } = await cockpitWithLinks();
    await client.patch(`/api/bookmarks/${links[2]?.bookmark.id ?? ''}`, { status: 'catalog' });
    expect((await list('view=library')).sort()).toEqual(['first', 'second']);
    expect(await list('view=catalog')).toEqual(['third']);
    expect((await list('')).sort()).toEqual(['first', 'second', 'third']);
    expect(await list('q=third')).toEqual(['third']);
    expect(await list(`q=${encodeURIComponent('is:catalog')}`)).toEqual(['third']);
    expect((await list(`q=${encodeURIComponent('-is:catalog')}`)).sort()).toEqual([
      'first',
      'second',
    ]);
  });

  it('trashing and restoring a catalog bookmark keeps it in the catalog', async () => {
    const { client, links, list } = await cockpitWithLinks();
    const id = links[0]?.bookmark.id ?? '';
    await client.patch(`/api/bookmarks/${id}`, { status: 'catalog' });
    await client.delete(`/api/bookmarks/${id}`);
    expect(await list('view=catalog')).toEqual([]);
    await client.patch(`/api/bookmarks/${id}`, { status: 'catalog' });
    expect(await list('view=catalog')).toEqual(['first']);
  });
});
