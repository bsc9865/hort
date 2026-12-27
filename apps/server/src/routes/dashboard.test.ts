import {
  collectionListResponseSchema,
  dashboardGroupSchema,
  dashboardItemSchema,
  dashboardSchema,
  dashboardTabSchema,
  fromCollectionsResponseSchema,
  exportV1Schema,
  type Dashboard,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { SAMPLE_EXPORT } from '../test/bookmark-files.js';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

async function signedIn() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const getDashboard = async (): Promise<Dashboard> =>
    dashboardSchema.parse(await (await client.get('/api/dashboard')).json());
  const createTab = async (body: Record<string, unknown> = { name: 'Work' }) =>
    dashboardTabSchema.parse(await (await client.post('/api/dashboard/tabs', body)).json());
  const createGroup = async (tabId: string, body: Record<string, unknown> = {}) =>
    dashboardGroupSchema.parse(
      await (await client.post('/api/dashboard/groups', { tabId, name: 'Tools', ...body })).json(),
    );
  return { ...ctx, client, getDashboard, createTab, createGroup };
}

describe('cockpit structure', () => {
  it('starts empty', async () => {
    const { getDashboard } = await signedIn();
    expect(await getDashboard()).toEqual({ tabs: [] });
  });

  it('creates tabs, groups and links in order', async () => {
    const { client, getDashboard, createTab, createGroup } = await signedIn();
    const work = await createTab({ name: 'Work', color: 'blue', columns: 4 });
    await createTab({ name: 'Home' });
    expect(work).toMatchObject({ name: 'Work', color: 'blue', columns: 4, groups: [] });

    const tools = await createGroup(work.id, { column: 2, color: 'green' });
    const res = await client.post('/api/dashboard/items', {
      groupId: tools.id,
      url: 'https://example.org/a',
      title: 'A',
    });
    expect(res.status).toBe(201);
    await client.post('/api/dashboard/items', { groupId: tools.id, url: 'https://example.org/b' });

    const dashboard = await getDashboard();
    expect(dashboard.tabs.map((t) => t.name)).toEqual(['Work', 'Home']);
    const group = dashboard.tabs[0]?.groups[0];
    expect(group).toMatchObject({ name: 'Tools', column: 2, color: 'green' });
    expect(group?.items.map((i) => i.bookmark.url)).toEqual([
      'https://example.org/a',
      'https://example.org/b',
    ]);
    expect(group?.items[0]?.bookmark.title).toBe('A');
  });

  it('clamps new groups to the tab column count', async () => {
    const { createTab, createGroup } = await signedIn();
    const tab = await createTab({ name: 'Narrow', columns: 2 });
    expect((await createGroup(tab.id, { column: 5 })).column).toBe(2);
  });

  it('updates and deletes tabs and groups without deleting bookmarks', async () => {
    const { client, getDashboard, createTab, createGroup } = await signedIn();
    const tab = await createTab();
    const group = await createGroup(tab.id);
    await client.post('/api/dashboard/items', {
      groupId: group.id,
      url: 'https://example.org/keep',
    });

    const renamed = dashboardTabSchema.parse(
      await (
        await client.patch(`/api/dashboard/tabs/${tab.id}`, {
          name: 'Renamed',
          columns: 6,
          color: null,
        })
      ).json(),
    );
    expect(renamed).toMatchObject({ name: 'Renamed', columns: 6, color: null });
    const moved = dashboardGroupSchema.parse(
      await (
        await client.patch(`/api/dashboard/groups/${group.id}`, { column: 3, name: 'Moved' })
      ).json(),
    );
    expect(moved).toMatchObject({ column: 3, name: 'Moved' });

    expect((await client.delete(`/api/dashboard/tabs/${tab.id}`)).status).toBe(204);
    expect((await getDashboard()).tabs).toHaveLength(0);
    const list = (await (await client.get('/api/bookmarks')).json()) as { items: unknown[] };
    expect(list.items).toHaveLength(1);
  });

  it('validates input', async () => {
    const { client, createTab } = await signedIn();
    await expectApiError(
      await client.post('/api/dashboard/tabs', { name: '  ' }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.post('/api/dashboard/tabs', { name: 'X', columns: 7 }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.post('/api/dashboard/tabs', { name: 'X', color: 'neon' }),
      400,
      'VALIDATION_FAILED',
    );
    const tab = await createTab();
    await expectApiError(
      await client.patch(`/api/dashboard/tabs/${tab.id}`, {}),
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('links', () => {
  it('reuses an existing bookmark for the same URL and rejects duplicates in a group', async () => {
    const { client, createTab, createGroup } = await signedIn();
    const saved = (await (
      await client.post('/api/bookmarks', { url: 'https://example.org/page' })
    ).json()) as { id: string };
    const tab = await createTab();
    const group = await createGroup(tab.id);

    const item = dashboardItemSchema.parse(
      await (
        await client.post('/api/dashboard/items', {
          groupId: group.id,
          url: 'https://www.example.org/page#x',
        })
      ).json(),
    );
    expect(item.bookmark.id).toBe(saved.id);
    await expectApiError(
      await client.post('/api/dashboard/items', { groupId: group.id, bookmarkId: saved.id }),
      409,
      'CONFLICT',
    );
  });

  it('the same bookmark can live in several groups', async () => {
    const { client, getDashboard, createTab, createGroup } = await signedIn();
    const saved = (await (
      await client.post('/api/bookmarks', { url: 'https://example.org/' })
    ).json()) as { id: string };
    const tab = await createTab();
    for (const name of ['One', 'Two']) {
      const group = await createGroup(tab.id, { name });
      expect(
        (await client.post('/api/dashboard/items', { groupId: group.id, bookmarkId: saved.id }))
          .status,
      ).toBe(201);
    }
    expect((await getDashboard()).tabs[0]?.groups.map((g) => g.items.length)).toEqual([1, 1]);
  });

  it('recolors and removes links; trashed bookmarks are hidden until restored', async () => {
    const { client, getDashboard, createTab, createGroup } = await signedIn();
    const tab = await createTab();
    const group = await createGroup(tab.id);
    const item = dashboardItemSchema.parse(
      await (
        await client.post('/api/dashboard/items', {
          groupId: group.id,
          url: 'https://example.org/x',
        })
      ).json(),
    );
    const recolored = dashboardItemSchema.parse(
      await (await client.patch(`/api/dashboard/items/${item.id}`, { color: 'red' })).json(),
    );
    expect(recolored.color).toBe('red');

    await client.delete(`/api/bookmarks/${item.bookmark.id}`);
    expect((await getDashboard()).tabs[0]?.groups[0]?.items).toHaveLength(0);
    await client.patch(`/api/bookmarks/${item.bookmark.id}`, { status: 'active' });
    expect((await getDashboard()).tabs[0]?.groups[0]?.items).toHaveLength(1);

    expect((await client.delete(`/api/dashboard/items/${item.id}`)).status).toBe(204);
    expect((await getDashboard()).tabs[0]?.groups[0]?.items).toHaveLength(0);
  });

  // The metadata job resolves example.org via DNS before the test policy refuses it; slow DNS
  // answers made this flaky with the default 5 s.
  it('creates new bookmarks with background metadata', { timeout: 20_000 }, async () => {
    const { client, createTab, createGroup, services } = await signedIn();
    const tab = await createTab();
    const group = await createGroup(tab.id);
    await client.post('/api/dashboard/items', {
      groupId: group.id,
      url: 'https://example.org/new',
    });
    const jobs = await services.worker.runDue();
    expect(jobs).toBe(1);
  });
});

describe('isolation between users', () => {
  it("other users' tabs, groups and links are 404", async () => {
    const { app, db, client, createTab, createGroup } = await signedIn();
    const tab = await createTab();
    const group = await createGroup(tab.id);
    const item = dashboardItemSchema.parse(
      await (
        await client.post('/api/dashboard/items', {
          groupId: group.id,
          url: 'https://example.org/',
        })
      ).json(),
    );
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'battery staple' });

    expect(dashboardSchema.parse(await (await bob.get('/api/dashboard')).json()).tabs).toHaveLength(
      0,
    );
    await expectApiError(
      await bob.patch(`/api/dashboard/tabs/${tab.id}`, { name: 'x' }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(await bob.delete(`/api/dashboard/groups/${group.id}`), 404, 'NOT_FOUND');
    await expectApiError(
      await bob.patch(`/api/dashboard/items/${item.id}`, { color: 'red' }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await bob.post('/api/dashboard/groups', { tabId: tab.id, name: 'x' }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await bob.post('/api/dashboard/items', { groupId: group.id, url: 'https://example.org/' }),
      404,
      'NOT_FOUND',
    );
    // Bob cannot place Ada's bookmark in his own cockpit either.
    const bobTab = dashboardTabSchema.parse(
      await (await bob.post('/api/dashboard/tabs', { name: 'Bob' })).json(),
    );
    const bobGroup = dashboardGroupSchema.parse(
      await (await bob.post('/api/dashboard/groups', { tabId: bobTab.id, name: 'G' })).json(),
    );
    await expectApiError(
      await bob.post('/api/dashboard/items', {
        groupId: bobGroup.id,
        bookmarkId: item.bookmark.id,
      }),
      404,
      'NOT_FOUND',
    );
  });

  it('requires a session', async () => {
    const { app } = createTestApp();
    await expectApiError(await createClient(app).get('/api/dashboard'), 401, 'UNAUTHORIZED');
  });
});

describe('from collections', () => {
  async function imported() {
    const ctx = await signedIn();
    const cookie = [...ctx.client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const form = new FormData();
    form.set('file', new File([SAMPLE_EXPORT], 'b.html', { type: 'text/html' }));
    await ctx.app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: { cookie, origin: ORIGIN },
      body: form,
    });
    const collections = collectionListResponseSchema.parse(
      await (await ctx.client.get('/api/collections')).json(),
    ).items;
    return { ...ctx, collections };
  }

  it('lists collections with parent ids and bookmark counts', async () => {
    const { collections } = await imported();
    const work = collections.find((c) => c.name === 'Work');
    expect(work).toMatchObject({ parentId: null, bookmarkCount: 0 });
    expect(collections.find((c) => c.name === 'Tools')).toMatchObject({
      parentId: work?.id,
      bookmarkCount: 2,
    });
  });

  it('turns collections into tabs with groups and links', async () => {
    const { client, getDashboard, collections } = await imported();
    const ids = collections.filter((c) => c.parentId === null).map((c) => c.id);
    const res = await client.post('/api/dashboard/from-collections', { collectionIds: ids });
    expect(res.status).toBe(201);
    const result = fromCollectionsResponseSchema.parse(await res.json());
    expect(result).toMatchObject({ tabsCreated: 2, groupsCreated: 3, itemsCreated: 4 });

    const dashboard = await getDashboard();
    expect(dashboard.tabs[0]?.id).toBe(result.firstTabId);
    const work = dashboard.tabs.find((t) => t.name === 'Work');
    expect(work?.groups.map((g) => [g.name, g.column, g.items.length])).toEqual([
      ['Tools', 1, 2],
      ['Empty group', 2, 0],
    ]);
    // Bookmarks directly in "Private" form a group named after the collection.
    const privateTab = dashboard.tabs.find((t) => t.name === 'Private');
    expect(privateTab?.groups.map((g) => [g.name, g.items.length])).toEqual([['Private', 2]]);
    expect(privateTab?.columns).toBe(1);
  });

  it('names the group of loose links beside sub-collections as asked (review 3, N-K7)', async () => {
    const { client, getDashboard } = await signedIn();
    const idOf = async (res: Response) => ((await res.json()) as { id: string }).id;
    const bar = await idOf(await client.post('/api/collections', { name: 'Bookmarks bar' }));
    const news = await idOf(await client.post('/api/collections', { name: 'News', parentId: bar }));
    await client.post('/api/bookmarks', { url: 'https://loose.example/', collectionIds: [bar] });
    await client.post('/api/bookmarks', { url: 'https://news.example/', collectionIds: [news] });
    const res = await client.post('/api/dashboard/from-collections', {
      collectionIds: [bar],
      looseGroupName: 'More links',
    });
    expect(res.status).toBe(201);
    const tab = (await getDashboard()).tabs.find((t) => t.name === 'Bookmarks bar');
    expect(tab?.groups.map((g) => [g.name, g.items.length])).toEqual([
      ['More links', 1],
      ['News', 1],
    ]);
  });

  it('keeps collection-long names editable and exportable', async () => {
    const { client, getDashboard } = await signedIn();
    const long = `Long ${'n'.repeat(175)}`;
    const idOf = async (res: Response) => ((await res.json()) as { id: string }).id;
    const parent = await idOf(await client.post('/api/collections', { name: long }));
    const child = await idOf(
      await client.post('/api/collections', { name: `${long} child`, parentId: parent }),
    );
    await client.post('/api/bookmarks', { url: 'https://long.example/', collectionIds: [child] });
    const created = await client.post('/api/dashboard/from-collections', {
      collectionIds: [parent],
    });
    expect(created.status).toBe(201);
    const tab = (await getDashboard()).tabs.find((t) => t.name === long);
    const group = tab?.groups[0];
    expect(group?.name).toBe(`${long} child`);
    // Saving the group unchanged (e.g. only a new color) used to fail with VALIDATION_FAILED.
    const saved = await client.patch(`/api/dashboard/groups/${String(group?.id)}`, {
      name: group?.name,
      color: 'green',
    });
    expect(saved.status).toBe(200);
    // And the export of such a cockpit can be restored.
    const exported: unknown = await (await client.get('/api/export?format=json')).json();
    expect(exportV1Schema.safeParse(exported).success).toBe(true);
  });

  it('can put all collections into one tab, one group each', async () => {
    const { client, getDashboard, collections } = await imported();
    const ids = collections.filter((c) => c.parentId === null).map((c) => c.id);
    await expectApiError(
      await client.post('/api/dashboard/from-collections', { collectionIds: ids, mode: 'oneTab' }),
      400,
      'VALIDATION_FAILED',
    );
    const res = await client.post('/api/dashboard/from-collections', {
      collectionIds: ids,
      mode: 'oneTab',
      tabName: 'Start',
    });
    expect(res.status).toBe(201);
    expect(fromCollectionsResponseSchema.parse(await res.json())).toMatchObject({
      tabsCreated: 1,
      groupsCreated: 2,
      itemsCreated: 4,
    });
    const start = (await getDashboard()).tabs.find((t) => t.name === 'Start');
    // Sub-collections are folded into their collection's group; groups side by side.
    expect(start?.groups.map((g) => [g.name, g.column, g.items.length])).toEqual([
      ['Work', 1, 2],
      ['Private', 2, 2],
    ]);
    expect(start?.columns).toBe(2);
  });

  it('rejects unknown collections', async () => {
    const { client } = await signedIn();
    await expectApiError(
      await client.post('/api/dashboard/from-collections', { collectionIds: ['nope'] }),
      404,
      'NOT_FOUND',
    );
  });
});

describe('reordering and moving', () => {
  async function withLinks() {
    const ctx = await signedIn();
    const tab = await ctx.createTab({ name: 'Main', columns: 3 });
    const a = await ctx.createGroup(tab.id, { name: 'A', column: 1 });
    const b = await ctx.createGroup(tab.id, { name: 'B', column: 1 });
    const c = await ctx.createGroup(tab.id, { name: 'C', column: 2 });
    const add = async (groupId: string, path: string) =>
      dashboardItemSchema.parse(
        await (
          await ctx.client.post('/api/dashboard/items', {
            groupId,
            url: `https://example.org/${path}`,
            title: path,
          })
        ).json(),
      );
    const links = {
      one: await add(a.id, 'one'),
      two: await add(a.id, 'two'),
      three: await add(a.id, 'three'),
    };
    return { ...ctx, tab, groups: { a, b, c }, links };
  }
  const titles = (group: { items: { bookmark: { title: string } }[] } | undefined) =>
    group?.items.map((i) => i.bookmark.title);

  it('orders links within a group', async () => {
    const { client, groups, links } = await withLinks();
    const res = await client.put(`/api/dashboard/groups/${groups.a.id}/items`, {
      itemIds: [links.three.id, links.one.id, links.two.id],
    });
    expect(titles(dashboardGroupSchema.parse(await res.json()))).toEqual(['three', 'one', 'two']);
  });

  it('moves links between groups by listing them in the target', async () => {
    const { client, getDashboard, groups, links } = await withLinks();
    await client.put(`/api/dashboard/groups/${groups.c.id}/items`, { itemIds: [links.two.id] });
    const tab = (await getDashboard()).tabs[0];
    expect(titles(tab?.groups.find((g) => g.name === 'A'))).toEqual(['one', 'three']);
    expect(titles(tab?.groups.find((g) => g.name === 'C'))).toEqual(['two']);
  });

  it('keeps unlisted links after the listed ones', async () => {
    const { client, groups, links } = await withLinks();
    const res = await client.put(`/api/dashboard/groups/${groups.a.id}/items`, {
      itemIds: [links.three.id],
    });
    expect(titles(dashboardGroupSchema.parse(await res.json()))).toEqual(['three', 'one', 'two']);
  });

  it('moves a single link via PATCH groupId and rejects duplicates', async () => {
    const { client, groups, links } = await withLinks();
    const moved = await client.patch(`/api/dashboard/items/${links.one.id}`, {
      groupId: groups.b.id,
    });
    expect(moved.status).toBe(200);
    // Put the same bookmark into A again, then try to move it back: conflict.
    await client.post('/api/dashboard/items', {
      groupId: groups.a.id,
      bookmarkId: links.one.bookmark.id,
    });
    await expectApiError(
      await client.patch(`/api/dashboard/items/${links.one.id}`, { groupId: groups.a.id }),
      409,
      'CONFLICT',
    );
    await expectApiError(
      await client.put(`/api/dashboard/groups/${groups.a.id}/items`, { itemIds: [links.one.id] }),
      409,
      'CONFLICT',
    );
  });

  it('sets the column layout of a tab', async () => {
    const { client, tab, groups } = await withLinks();
    const res = await client.put(`/api/dashboard/tabs/${tab.id}/layout`, {
      columns: [[groups.c.id], [], [groups.b.id, groups.a.id]],
    });
    const updated = dashboardTabSchema.parse(await res.json());
    expect(updated.groups.map((g) => [g.name, g.column])).toEqual([
      ['C', 1],
      ['B', 3],
      ['A', 3],
    ]);
  });

  it('rejects incomplete layouts and too many columns', async () => {
    const { client, tab, groups } = await withLinks();
    await expectApiError(
      await client.put(`/api/dashboard/tabs/${tab.id}/layout`, { columns: [[groups.a.id]] }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.put(`/api/dashboard/tabs/${tab.id}/layout`, {
        columns: [[groups.a.id], [groups.b.id], [groups.c.id], []],
      }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('moves a group to another tab', async () => {
    const { client, getDashboard, createTab, groups } = await withLinks();
    const other = await createTab({ name: 'Other', columns: 2 });
    const res = await client.patch(`/api/dashboard/groups/${groups.c.id}`, {
      tabId: other.id,
      column: 5,
    });
    expect(dashboardGroupSchema.parse(await res.json())).toMatchObject({
      tabId: other.id,
      column: 2,
    });
    const dashboard = await getDashboard();
    expect(dashboard.tabs.find((t) => t.name === 'Other')?.groups.map((g) => g.name)).toEqual([
      'C',
    ]);
  });

  it('reorders tabs and requires every tab', async () => {
    const { client, getDashboard, createTab, tab } = await withLinks();
    const second = await createTab({ name: 'Second' });
    const res = await client.put('/api/dashboard/tabs/order', { tabIds: [second.id, tab.id] });
    expect(res.status).toBe(200);
    expect((await getDashboard()).tabs.map((t) => t.name)).toEqual(['Second', 'Main']);
    await expectApiError(
      await client.put('/api/dashboard/tabs/order', { tabIds: [second.id] }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('stores the sort mode of a group', async () => {
    const { client, groups } = await withLinks();
    const res = await client.patch(`/api/dashboard/groups/${groups.a.id}`, { sortMode: 'alpha' });
    expect(dashboardGroupSchema.parse(await res.json()).sortMode).toBe('alpha');
  });

  it("cannot reorder or move another user's items", async () => {
    const { app, db, client, groups, links } = await withLinks();
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'battery staple' });
    const bobTab = dashboardTabSchema.parse(
      await (await bob.post('/api/dashboard/tabs', { name: 'B' })).json(),
    );
    const bobGroup = dashboardGroupSchema.parse(
      await (await bob.post('/api/dashboard/groups', { tabId: bobTab.id, name: 'G' })).json(),
    );
    await expectApiError(
      await bob.put(`/api/dashboard/groups/${bobGroup.id}/items`, { itemIds: [links.one.id] }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await bob.put(`/api/dashboard/groups/${groups.a.id}/items`, { itemIds: [] }),
      404,
      'NOT_FOUND',
    );
    expect((await client.get('/api/dashboard')).status).toBe(200);
  });
});
