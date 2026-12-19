import {
  apiErrorSchema,
  bookmarkListResponseSchema,
  bookmarkSchema,
  collectionListResponseSchema,
  collectionSummarySchema,
  deleteCollectionResponseSchema,
  mergeCollectionResponseSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp } from '../test/harness.js';

async function signedIn() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const create = async (name: string, parentId: string | null = null) =>
    collectionSummarySchema.parse(
      await (await client.post('/api/collections', { name, parentId })).json(),
    );
  const paths = async () =>
    collectionListResponseSchema
      .parse(await (await client.get('/api/collections')).json())
      .items.map((item) => item.path);
  const save = async (title: string, collectionIds: string[] = []) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', {
          url: `https://${title}.example/`,
          title,
          collectionIds,
        })
      ).json(),
    );
  const titlesIn = async (collectionId: string) =>
    bookmarkListResponseSchema
      .parse(await (await client.get(`/api/bookmarks?collectionId=${collectionId}`)).json())
      .items.map((b) => b.title)
      .sort();
  return { ...ctx, client, create, paths, save, titlesIn };
}

describe('collections', () => {
  it('creates nested collections and lists them depth-first with paths', async () => {
    const { create, paths } = await signedIn();
    const work = await create('Work');
    const tools = await create('Tools', work.id);
    await create('CLI', tools.id);
    await create('Home');
    expect(tools.path).toBe('Work / Tools');
    expect(await paths()).toEqual(['Work', 'Work / Tools', 'Work / Tools / CLI', 'Home']);
  });

  it('renames, recolors and moves, refusing cycles and unknown parents', async () => {
    const { client, create, paths } = await signedIn();
    const a = await create('A');
    const b = await create('B', a.id);
    const patch = (id: string, body: unknown) => client.patch(`/api/collections/${id}`, body);

    const renamed = collectionSummarySchema.parse(
      await (await patch(b.id, { name: 'Bee', color: 'blue' })).json(),
    );
    expect(renamed).toMatchObject({ name: 'Bee', path: 'A / Bee', color: 'blue' });

    const cycle = await patch(a.id, { parentId: b.id });
    expect(cycle.status).toBe(400);
    expect(apiErrorSchema.parse(await cycle.json()).error.code).toBe('VALIDATION_FAILED');
    expect((await patch(a.id, { parentId: a.id })).status).toBe(400);
    expect((await patch(a.id, { parentId: 'nope' })).status).toBe(400);
    expect((await patch(a.id, { name: '   ' })).status).toBe(400);

    await patch(b.id, { parentId: null });
    expect(await paths()).toEqual(['A', 'Bee']);
  });

  it('keeps an emoji as the symbol and rejects anything else', async () => {
    const { client, create } = await signedIn();
    const a = await create('A');
    const patch = (body: unknown) => client.patch(`/api/collections/${a.id}`, body);
    const set = collectionSummarySchema.parse(await (await patch({ icon: '📚' })).json());
    expect(set.icon).toBe('📚');
    expect((await patch({ icon: 'books' })).status).toBe(400);
    expect((await patch({ icon: '📚📚📚📚📚📚📚📚📚' })).status).toBe(400);
    // Flags and keycaps are emoji too (ADR 0105); two flags are not one symbol.
    expect(collectionSummarySchema.parse(await (await patch({ icon: '🇮🇹' })).json()).icon).toBe(
      '🇮🇹',
    );
    expect(collectionSummarySchema.parse(await (await patch({ icon: '1️⃣' })).json()).icon).toBe(
      '1️⃣',
    );
    expect((await patch({ icon: '🇮🇹🇩🇪' })).status).toBe(400);
    expect((await patch({ icon: '1' })).status).toBe(400);
    const cleared = collectionSummarySchema.parse(await (await patch({ icon: null })).json());
    expect(cleared.icon).toBeNull();
    const created = await client.post('/api/collections', { name: 'B', icon: '👩‍💻' });
    expect(collectionSummarySchema.parse(await created.json()).icon).toBe('👩‍💻');
  });

  it('merges a collection into another: bookmarks and sub-collections move', async () => {
    const { client, create, save, paths } = await signedIn();
    const old = await create('Old');
    const child = await create('Child', old.id);
    const target = await create('Target');
    const both = await save('both', [old.id, target.id]);
    const only = await save('only', [old.id]);

    const res = await client.post(`/api/collections/${old.id}/merge`, { targetId: target.id });
    expect(res.status).toBe(200);
    const body = mergeCollectionResponseSchema.parse(await res.json());
    expect(body.bookmarksMoved).toBe(1);
    expect(body.target.bookmarkCount).toBe(2);
    expect(await paths()).toEqual(['Target', 'Target / Child']);
    const lookup = async (id: string) =>
      bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json()).collections;
    expect(await lookup(both.id)).toEqual([{ id: target.id, path: 'Target' }]);
    expect(await lookup(only.id)).toEqual([{ id: target.id, path: 'Target' }]);

    // Not into itself or below itself.
    const into = await client.post(`/api/collections/${target.id}/merge`, { targetId: child.id });
    expect(into.status).toBe(400);
    expect((await client.post(`/api/collections/nope/merge`, { targetId: target.id })).status).toBe(
      404,
    );
  });

  it('moves a collection to a place in the tree (drag and drop)', async () => {
    const { client, create, paths } = await signedIn();
    const a = await create('A');
    const b = await create('B');
    const c = await create('C');
    const child = await create('Child', a.id);
    const put = (id: string, parentId: string | null, index: number) =>
      client.put(`/api/collections/${id}/position`, { parentId, index });

    // Reorder at the top: C first.
    expect((await put(c.id, null, 0)).status).toBe(200);
    expect(await paths()).toEqual(['C', 'A', 'A / Child', 'B']);
    // Into another collection, before its child.
    expect((await put(b.id, a.id, 0)).status).toBe(200);
    expect(await paths()).toEqual(['C', 'A', 'A / B', 'A / Child']);
    // Out again, to the end.
    expect((await put(b.id, null, 99)).status).toBe(200);
    expect(await paths()).toEqual(['C', 'A', 'A / Child', 'B']);
    // Not into itself or below itself.
    expect((await put(a.id, child.id, 0)).status).toBe(400);
    expect((await put(a.id, a.id, 0)).status).toBe(400);
    expect((await put('nope', null, 0)).status).toBe(404);
  });

  it('sorts every level of the tree by name', async () => {
    const { client, create, paths } = await signedIn();
    const b = await create('beta');
    await create('Alpha');
    await create('zwei', b.id);
    await create('Eins', b.id);
    const res = await client.post('/api/collections/sort-by-name', {});
    expect(res.status).toBe(200);
    expect(await paths()).toEqual(['Alpha', 'beta', 'beta / Eins', 'beta / zwei']);
  });

  it('deletes a collection with its sub-collections but keeps the bookmarks', async () => {
    const { client, create, save, paths } = await signedIn();
    const a = await create('A');
    const b = await create('B', a.id);
    const other = await create('Other');
    const bookmark = await save('kept', [b.id, other.id]);

    const res = await client.delete(`/api/collections/${a.id}`);
    expect(deleteCollectionResponseSchema.parse(await res.json())).toEqual({
      collectionsDeleted: 2,
      bookmarksTrashed: 0,
    });
    expect(await paths()).toEqual(['Other']);
    const after = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(after.status).toBe('active');
    expect(after.collections).toEqual([{ id: other.id, path: 'Other' }]);
  });

  it('can move the bookmarks of a deleted collection tree to the trash, undoably', async () => {
    const { client, create, save, paths } = await signedIn();
    const a = await create('A');
    const b = await create('B', a.id);
    const other = await create('Other');
    const top = await save('top', [a.id]);
    const nested = await save('nested', [b.id, other.id]);
    const outside = await save('outside', [other.id]);

    const res = await client.delete(`/api/collections/${a.id}?bookmarks=trash`);
    expect(deleteCollectionResponseSchema.parse(await res.json())).toEqual({
      collectionsDeleted: 2,
      bookmarksTrashed: 2,
    });
    expect(await paths()).toEqual(['Other']);
    const status = async (id: string) =>
      bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json()).status;
    expect(await status(top.id)).toBe('trashed');
    expect(await status(nested.id)).toBe('trashed');
    expect(await status(outside.id)).toBe('active');
    expect((await client.delete(`/api/collections/${other.id}?bookmarks=all`)).status).toBe(400);
  });

  it('assigns bookmarks, replaces assignments and filters including sub-collections', async () => {
    const { client, create, save, titlesIn } = await signedIn();
    const a = await create('A');
    const b = await create('B', a.id);
    const one = await save('one', [a.id]);
    await save('two', [b.id, b.id]);
    await save('loose');
    expect(one.collections).toEqual([{ id: a.id, path: 'A' }]);
    expect(await titlesIn(a.id)).toEqual(['one', 'two']);
    expect(await titlesIn(b.id)).toEqual(['two']);
    expect(await titlesIn('unknown')).toEqual([]);

    const moved = bookmarkSchema.parse(
      await (await client.patch(`/api/bookmarks/${one.id}`, { collectionIds: [b.id] })).json(),
    );
    expect(moved.collectionPaths).toEqual(['A / B']);
    expect(await titlesIn(b.id)).toEqual(['one', 'two']);
  });

  it("refuses other users' collections everywhere", async () => {
    const { app, db, create } = await signedIn();
    const secret = await create('Secret');
    setRegistrationOpen(db, true);
    const eve = createClient(app);
    await eve.post('/api/auth/register', { email: 'eve@example.org', password: 'correct horse' });

    expect(
      (await eve.post('/api/bookmarks', { url: 'https://x.example/', collectionIds: [secret.id] }))
        .status,
    ).toBe(400);
    expect((await eve.post('/api/collections', { name: 'X', parentId: secret.id })).status).toBe(
      400,
    );
    expect((await eve.patch(`/api/collections/${secret.id}`, { name: 'Mine' })).status).toBe(404);
    expect((await eve.delete(`/api/collections/${secret.id}`)).status).toBe(404);
    expect(
      collectionListResponseSchema.parse(await (await eve.get('/api/collections')).json()).items,
    ).toEqual([]);
    expect(
      bookmarkListResponseSchema.parse(
        await (await eve.get(`/api/bookmarks?collectionId=${secret.id}`)).json(),
      ).items,
    ).toEqual([]);
  });
});
