import { bookmarks, bookmarkTags, dashboardItems, eq, sql } from '@hort/db';
import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  dashboardGroupSchema,
  dashboardTabSchema,
  emptyTrashResponseSchema,
  userSettingsSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { createClient, createTestApp } from '../test/harness.js';
import { setRegistrationOpen } from '../auth/instance.js';
import { purgeExpiredTrash } from '../trash/service.js';

const DAY = 24 * 60 * 60 * 1000;

async function signedIn(email = 'ada@example.org') {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email, password: 'correct horse' });
  const save = async (title: string, extra: Record<string, unknown> = {}) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: `https://${title}.example/`, title, ...extra })
      ).json(),
    );
  const titles = async (query: string) =>
    bookmarkListResponseSchema
      .parse(await (await client.get(`/api/bookmarks?${query}`)).json())
      .items.map((b) => b.title)
      .sort();
  return { ...ctx, client, save, titles };
}

describe('trash', () => {
  it('lists trashed bookmarks in view=trash and restores them', async () => {
    const { client, save, titles } = await signedIn();
    const gone = await save('gone');
    await save('kept');
    await client.delete(`/api/bookmarks/${gone.id}`);
    expect(await titles('view=trash')).toEqual(['gone']);
    expect(await titles('view=library')).toEqual(['kept']);

    await client.patch(`/api/bookmarks/${gone.id}`, { status: 'active' });
    expect(await titles('view=trash')).toEqual([]);
    expect(await titles('view=library')).toEqual(['gone', 'kept']);
  });

  it('deletes a trashed bookmark for good, with its tags and cockpit placements', async () => {
    const { client, db, save } = await signedIn();
    const tab = dashboardTabSchema.parse(
      await (await client.post('/api/dashboard/tabs', { name: 'T' })).json(),
    );
    const group = dashboardGroupSchema.parse(
      await (await client.post('/api/dashboard/groups', { tabId: tab.id, name: 'G' })).json(),
    );
    const bookmark = await save('doomed', { tags: ['x'] });
    await client.post('/api/dashboard/items', { groupId: group.id, bookmarkId: bookmark.id });

    // Only bookmarks in the trash can be deleted for good.
    expect((await client.delete(`/api/trash/${bookmark.id}`)).status).toBe(404);
    await client.delete(`/api/bookmarks/${bookmark.id}`);
    expect((await client.delete(`/api/trash/${bookmark.id}`)).status).toBe(204);

    expect(db.select().from(bookmarks).where(eq(bookmarks.id, bookmark.id)).all()).toEqual([]);
    expect(
      db.select().from(bookmarkTags).where(eq(bookmarkTags.bookmarkId, bookmark.id)).all(),
    ).toEqual([]);
    expect(
      db.select().from(dashboardItems).where(eq(dashboardItems.bookmarkId, bookmark.id)).all(),
    ).toEqual([]);
    const fts = db.get<{ n: number }>(sql`select count(*) as n from bookmarks_fts`);
    expect(fts.n).toBe(0);
  });

  it('empties the whole trash and nothing else', async () => {
    const { client, save, titles } = await signedIn();
    for (const title of ['a', 'b']) await client.delete(`/api/bookmarks/${(await save(title)).id}`);
    await save('c');
    const res = await client.delete('/api/trash');
    expect(emptyTrashResponseSchema.parse(await res.json())).toEqual({ deleted: 2 });
    expect(await titles('view=trash')).toEqual([]);
    expect(await titles('')).toEqual(['c']);
  });

  it("never touches another user's bookmarks", async () => {
    const owner = await signedIn('owner@example.org');
    const victim = await owner.save('private');
    await owner.client.delete(`/api/bookmarks/${victim.id}`);

    setRegistrationOpen(owner.db, true);
    const other = createClient(owner.app);
    await other.post('/api/auth/register', { email: 'eve@example.org', password: 'correct horse' });
    expect((await other.delete(`/api/trash/${victim.id}`)).status).toBe(404);
    expect(emptyTrashResponseSchema.parse(await (await other.delete('/api/trash')).json())).toEqual(
      { deleted: 0 },
    );
    expect(await owner.titles('view=trash')).toEqual(['private']);
  });
});

describe('settings and auto-empty', () => {
  it('reads defaults, validates and stores the retention', async () => {
    const { client } = await signedIn();
    expect(userSettingsSchema.parse(await (await client.get('/api/settings')).json())).toEqual({
      trashRetentionDays: 30,
      linkCheckEnabled: true,
      waybackLookup: false,
      waybackSave: false,
      archiveOnSave: true,
      archiveRespectNoarchive: true,
      archivePdf: false,
      archiveExcludedDomains: [],
      readerFont: 'serif',
      readerFontSize: 19,
      readerWidth: 'medium',
      readerTheme: 'auto',
      aiSemanticSearch: true,
      aiTagSuggestions: true,
      aiSummaries: true,
      aiChat: true,
      aiOrganize: true,
      trackOpens: true,
      catalogSuggestMonths: 6,
      mailDigest: 'off',
      customCss: '',
      tour: 'pending',
      libraryView: {},
      collectionViews: {},
    });
    expect((await client.patch('/api/settings', { trashRetentionDays: -1 })).status).toBe(400);
    expect((await client.patch('/api/settings', { unknown: 1 })).status).toBe(400);
    const res = await client.patch('/api/settings', { trashRetentionDays: 7 });
    expect(userSettingsSchema.parse(await res.json()).trashRetentionDays).toBe(7);
    expect(
      userSettingsSchema.parse(await (await client.get('/api/settings')).json()).trashRetentionDays,
    ).toBe(7);
  });

  it('purges trash older than the retention; 0 keeps it forever', async () => {
    const { client, db, save, titles } = await signedIn();
    const old = await save('old');
    const fresh = await save('fresh');
    await client.delete(`/api/bookmarks/${old.id}`);
    await client.delete(`/api/bookmarks/${fresh.id}`);
    const now = new Date();
    db.update(bookmarks)
      .set({ trashedAt: new Date(now.getTime() - 31 * DAY) })
      .where(eq(bookmarks.id, old.id))
      .run();

    await client.patch('/api/settings', { trashRetentionDays: 0 });
    expect(purgeExpiredTrash(db, now)).toBe(0);

    await client.patch('/api/settings', { trashRetentionDays: 30 });
    expect(purgeExpiredTrash(db, now)).toBe(1);
    expect(await titles('view=trash')).toEqual(['fresh']);
  });
});
