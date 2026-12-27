import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  collectionListResponseSchema,
  collectionMemberListSchema,
  collectionSummarySchema,
  sharedBookmarkListSchema,
  sharedCollectionListSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

const PASSWORD = 'correct horse';

async function setup() {
  const ctx = createTestApp();
  const owner = createClient(ctx.app);
  await owner.post('/api/auth/register', { email: 'owner@example.org', password: PASSWORD });
  setRegistrationOpen(ctx.db, true);
  const person = async (email: string) => {
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', { email, password: PASSWORD });
    return client;
  };
  const viewer = await person('viewer@example.org');
  const editor = await person('editor@example.org');
  const outsider = await person('outsider@example.org');
  const collection = async (name: string, parentId?: string) =>
    collectionSummarySchema.parse(
      await (
        await owner.post('/api/collections', { name, ...(parentId ? { parentId } : {}) })
      ).json(),
    );
  const team = await collection('Team');
  const sub = await collection('Sub', team.id);
  const save = async (title: string, collectionIds: string[], tags: string[] = []) =>
    bookmarkSchema.parse(
      await (
        await owner.post('/api/bookmarks', {
          url: `https://${title}.example/`,
          title,
          collectionIds,
          tags,
        })
      ).json(),
    );
  const inTeam = await save('team-link', [team.id], ['shared-tag']);
  const inSub = await save('sub-link', [sub.id]);
  const privateOne = await save('private', []);
  await owner.post(`/api/collections/${team.id}/members`, {
    email: 'viewer@example.org',
    role: 'viewer',
  });
  await owner.post(`/api/collections/${team.id}/members`, {
    email: 'editor@example.org',
    role: 'editor',
  });
  const list = async (client: typeof owner, q = '') =>
    sharedBookmarkListSchema.parse(
      await (await client.get(`/api/shared/${team.id}/bookmarks${q ? `?q=${q}` : ''}`)).json(),
    );
  return {
    ...ctx,
    owner,
    viewer,
    editor,
    outsider,
    team,
    sub,
    inTeam,
    inSub,
    privateOne,
    list,
    person,
  };
}

describe('shared collections', () => {
  it('lists members for the owner and shows the share count', async () => {
    const { owner, team } = await setup();
    const members = collectionMemberListSchema.parse(
      await (await owner.get(`/api/collections/${team.id}/members`)).json(),
    ).items;
    expect(members.map((m) => `${m.email}:${m.role}`)).toEqual([
      'viewer@example.org:viewer',
      'editor@example.org:editor',
    ]);
    const collections = collectionListResponseSchema.parse(
      await (await owner.get('/api/collections')).json(),
    ).items;
    expect(collections.find((c) => c.id === team.id)?.memberCount).toBe(2);
    // Each with a reason the app translates (ERROR_REASONS).
    const reason = async (email: string, status: number, code: string) =>
      (
        await expectApiError(
          await owner.post(`/api/collections/${team.id}/members`, { email }),
          status,
          code,
        )
      ).error.issues?.map((issue) => issue.code);
    expect(await reason('nobody@example.org', 404, 'NOT_FOUND')).toEqual(['no_account']);
    expect(await reason('viewer@example.org', 409, 'CONFLICT')).toEqual(['already_member']);
    expect(await reason('owner@example.org', 409, 'CONFLICT')).toEqual(['is_owner']);
  });

  it('shows members the collection with sub-collections, apart from their own library', async () => {
    const { viewer, list, team, inTeam, inSub, privateOne } = await setup();
    const shared = sharedCollectionListSchema.parse(
      await (await viewer.get('/api/shared')).json(),
    ).items;
    expect(shared).toEqual([
      {
        id: team.id,
        name: 'Team',
        color: null,
        ownerEmail: 'owner@example.org',
        role: 'viewer',
        bookmarks: 2,
      },
    ]);
    const page = await list(viewer);
    expect(page.items.map((b) => b.id).sort()).toEqual([inTeam.id, inSub.id].sort());
    expect(page.items.find((b) => b.id === inTeam.id)?.tags).toEqual(['shared-tag']);
    expect(page.items.map((b) => b.id)).not.toContain(privateOne.id);
    expect((await list(viewer, 'sub')).items.map((b) => b.id)).toEqual([inSub.id]);
    // Not in the viewer's own library or search.
    const own = bookmarkListResponseSchema.parse(await (await viewer.get('/api/bookmarks')).json());
    expect(own.items).toEqual([]);
    const searched = bookmarkListResponseSchema.parse(
      await (await viewer.get('/api/bookmarks?q=team')).json(),
    );
    expect(searched.items).toEqual([]);
    // Sub-collections are reachable through the shared parent.
    const subPage = sharedBookmarkListSchema.parse(
      await (await viewer.get(`/api/shared/${team.id}/bookmarks`)).json(),
    );
    expect(subPage.collection.role).toBe('viewer');
  });

  it('lets viewers read only', async () => {
    const { viewer, team, inTeam } = await setup();
    await expectApiError(
      await viewer.post(`/api/shared/${team.id}/bookmarks`, { url: 'https://x.example/' }),
      403,
      'FORBIDDEN',
    );
    await expectApiError(
      await viewer.patch(`/api/shared/${team.id}/bookmarks/${inTeam.id}`, { title: 'x' }),
      403,
      'FORBIDDEN',
    );
    await expectApiError(
      await viewer.delete(`/api/shared/${team.id}/bookmarks/${inTeam.id}`),
      403,
      'FORBIDDEN',
    );
    await expectApiError(await viewer.get(`/api/collections/${team.id}/members`), 403, 'FORBIDDEN');
  });

  it("lets editors add, change and remove bookmarks in the owner's account", async () => {
    const { editor, owner, team, inTeam, inSub, list } = await setup();
    const created = bookmarkSchema.parse(
      await (
        await editor.post(`/api/shared/${team.id}/bookmarks`, {
          url: 'https://added.example/',
          title: 'Added by editor',
          tags: ['from-editor'],
        })
      ).json(),
    );
    expect(created.collectionPaths).toEqual(['Team']);
    const ownerView = bookmarkSchema.parse(
      await (await owner.get(`/api/bookmarks/${created.id}`)).json(),
    );
    expect(ownerView).toMatchObject({ title: 'Added by editor', tags: ['from-editor'] });
    expect(
      bookmarkListResponseSchema.parse(await (await editor.get('/api/bookmarks')).json()).items,
    ).toEqual([]);

    const changed = bookmarkSchema.parse(
      await (
        await editor.patch(`/api/shared/${team.id}/bookmarks/${inTeam.id}`, {
          title: 'Renamed',
          tags: ['a', 'b'],
        })
      ).json(),
    );
    expect(changed).toMatchObject({ title: 'Renamed', tags: ['a', 'b'] });

    // Only in the shared collection → the owner's trash; elsewhere too → just taken out.
    expect(
      await (await editor.delete(`/api/shared/${team.id}/bookmarks/${inSub.id}`)).json(),
    ).toEqual({ trashed: true });
    expect(
      bookmarkSchema.parse(await (await owner.get(`/api/bookmarks/${inSub.id}`)).json()).status,
    ).toBe('trashed');
    const elsewhere = await owner.post('/api/collections', { name: 'Elsewhere' });
    const other = collectionSummarySchema.parse(await elsewhere.json());
    await owner.patch(`/api/bookmarks/${inTeam.id}`, { collectionIds: [team.id, other.id] });
    expect(
      await (await editor.delete(`/api/shared/${team.id}/bookmarks/${inTeam.id}`)).json(),
    ).toEqual({ trashed: false });
    expect((await list(editor)).items.map((b) => b.title)).toEqual(['Added by editor']);
    // Bookmarks outside the shared collection cannot be touched through it.
    await expectApiError(
      await editor.patch(`/api/shared/${team.id}/bookmarks/${inTeam.id}`, { title: 'x' }),
      404,
      'NOT_FOUND',
    );
  });

  it('lets collection admins manage members, members leave, owners stop sharing', async () => {
    const { owner, viewer, editor, team, person } = await setup();
    const members = async () =>
      collectionMemberListSchema.parse(
        await (await owner.get(`/api/collections/${team.id}/members`)).json(),
      ).items;
    const editorId = (await members()).find((m) => m.email === 'editor@example.org')?.userId ?? '';
    await owner.patch(`/api/collections/${team.id}/members/${editorId}`, { role: 'admin' });
    await person('new@example.org');
    expect(
      (
        await editor.post(`/api/collections/${team.id}/members`, {
          email: 'new@example.org',
          role: 'viewer',
        })
      ).status,
    ).toBe(201);
    expect((await viewer.delete(`/api/shared/${team.id}/membership`)).status).toBe(204);
    expect(
      sharedCollectionListSchema.parse(await (await viewer.get('/api/shared')).json()).items,
    ).toEqual([]);
    await expectApiError(await viewer.get(`/api/shared/${team.id}/bookmarks`), 404, 'NOT_FOUND');
    expect((await owner.delete(`/api/collections/${team.id}/members/${editorId}`)).status).toBe(
      204,
    );
    expect((await members()).map((m) => m.email)).toEqual(['new@example.org']);
  });

  it('gives outsiders nothing and keeps shares when the collection is deleted', async () => {
    const { outsider, owner, viewer, team, inTeam } = await setup();
    await expectApiError(await outsider.get(`/api/shared/${team.id}/bookmarks`), 404, 'NOT_FOUND');
    await expectApiError(
      await outsider.get(`/api/collections/${team.id}/members`),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await outsider.post(`/api/collections/${team.id}/members`, { email: 'outsider@example.org' }),
      404,
      'NOT_FOUND',
    );
    // Members never reach the owner's bookmarks through the normal API.
    await expectApiError(await viewer.get(`/api/bookmarks/${inTeam.id}`), 404, 'NOT_FOUND');
    await owner.delete(`/api/collections/${team.id}`);
    expect(
      sharedCollectionListSchema.parse(await (await viewer.get('/api/shared')).json()).items,
    ).toEqual([]);
  });
});
