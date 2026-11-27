import { auditLog, eq } from '@hort/db';
import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  tagListResponseSchema,
  tagOperationResponseSchema,
  tagSchema,
  tagUndoResponseSchema,
  type Tag,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const save = async (title: string, tags: string[]) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: `https://${title}.example/`, title, tags })
      ).json(),
    );
  const all = async (): Promise<Tag[]> =>
    tagListResponseSchema.parse(await (await client.get('/api/tags?limit=1000')).json()).items;
  const byName = async (name: string) => {
    const tag = (await all()).find((t) => t.name === name);
    if (!tag) throw new Error(`no tag ${name}`);
    return tag;
  };
  const create = async (body: unknown) => {
    const res = await client.post('/api/tags', body);
    expect(res.status).toBe(201);
    return tagSchema.parse(await res.json());
  };
  const patch = (id: string, body: unknown) => client.patch(`/api/tags/${id}`, body);
  const tagsOf = async (id: string) =>
    bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json()).tags;
  const search = async (q: string) =>
    bookmarkListResponseSchema
      .parse(await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json())
      .items.map((b) => b.title)
      .sort();
  const undo = async (operationId: string) =>
    tagUndoResponseSchema.parse(
      await (await client.post(`/api/tags/operations/${operationId}/undo`, {})).json(),
    );
  return { ...ctx, client, save, all, byName, create, patch, tagsOf, search, undo };
}

describe('tag manager', () => {
  it('creates tags with a parent and a color, and lists both', async () => {
    const { create, all, client } = await setup();
    const dev = await create({ name: '  Dev ', color: 'blue' });
    expect(dev).toMatchObject({ name: 'Dev', parentId: null, color: 'blue', count: 0 });
    const rust = await create({ name: 'Rust', parentId: dev.id });
    expect(rust).toMatchObject({ parentId: dev.id, color: null });
    expect((await all()).map((t) => t.name).sort()).toEqual(['Dev', 'Rust']);

    await expectApiError(await client.post('/api/tags', { name: 'dev' }), 409, 'CONFLICT');
    await expectApiError(
      await client.post('/api/tags', { name: 'x', parentId: 'nope' }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await client.post('/api/tags', { name: 'x', color: '#ff0000' }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('renames a tag everywhere, including the search index', async () => {
    const { save, byName, patch, tagsOf, search, client } = await setup();
    const one = await save('one', ['js', 'web']);
    await save('two', ['web']);
    const js = await byName('js');
    const res = await patch(js.id, { name: 'JavaScript' });
    expect(tagSchema.parse(await res.json())).toMatchObject({ name: 'JavaScript', count: 1 });
    expect(await tagsOf(one.id)).toContain('JavaScript');
    expect(await search('javascript')).toEqual(['one']);
    expect(await search('tag:JavaScript')).toEqual(['one']);

    // Changing only the case is a rename, another tag's name is a conflict.
    expect((await patch(js.id, { name: 'javascript' })).status).toBe(200);
    await expectApiError(await patch(js.id, { name: 'WEB' }), 409, 'CONFLICT');
    await expectApiError(await client.patch('/api/tags/nope', { name: 'x' }), 404, 'NOT_FOUND');
  });

  it('moves tags in the tree but never inside themselves', async () => {
    const { create, patch } = await setup();
    const a = await create({ name: 'a' });
    const b = await create({ name: 'b', parentId: a.id });
    const c = await create({ name: 'c', parentId: b.id });
    await expectApiError(await patch(a.id, { parentId: c.id }), 400, 'VALIDATION_FAILED');
    await expectApiError(await patch(a.id, { parentId: a.id }), 400, 'VALIDATION_FAILED');
    const moved = tagSchema.parse(await (await patch(c.id, { parentId: null })).json());
    expect(moved.parentId).toBeNull();
    expect(tagSchema.parse(await (await patch(c.id, { color: 'red' })).json()).color).toBe('red');
    expect(tagSchema.parse(await (await patch(c.id, { color: null })).json()).color).toBeNull();
  });

  it('limits the depth of the tree', async () => {
    const { create, patch } = await setup();
    let parentId: string | null = null;
    const chain: Tag[] = [];
    for (let i = 0; i < 10; i += 1) {
      const tag: Tag = await create({ name: `t${String(i)}`, parentId });
      chain.push(tag);
      parentId = tag.id;
    }
    const extra = await create({ name: 'extra' });
    await expectApiError(await patch(extra.id, { parentId }), 400, 'VALIDATION_FAILED');
    // A subtree counts with its height.
    const top = await create({ name: 'top' });
    await create({ name: 'below', parentId: top.id });
    await expectApiError(await patch(top.id, { parentId: chain[8]?.id }), 400, 'VALIDATION_FAILED');
  });

  it('includes child tags in tag: searches', async () => {
    const { save, byName, patch, search } = await setup();
    await save('rusty', ['rust']);
    await save('devvy', ['dev']);
    await save('other', ['misc']);
    await patch((await byName('rust')).id, { parentId: (await byName('dev')).id });
    expect(await search('tag:dev')).toEqual(['devvy', 'rusty']);
    expect(await search('tag:rust')).toEqual(['rusty']);
    expect(await search('-tag:dev')).toEqual(['other']);
  });

  it('merges tags and undoes the merge', async () => {
    const { save, byName, create, client, tagsOf, all, search, undo, db } = await setup();
    const a = await save('a', ['js']);
    const b = await save('b', ['javascript', 'js']);
    const c = await save('c', ['JavaScript-Code']);
    const target = await byName('javascript');
    const js = await byName('js');
    const code = await byName('JavaScript-Code');
    await create({ name: 'react', parentId: js.id });

    const res = await client.post('/api/tags/merge', {
      sourceIds: [js.id, code.id, target.id],
      targetId: target.id,
    });
    const result = tagOperationResponseSchema.parse(await res.json());
    expect(result).toMatchObject({ tags: 2, bookmarks: 3 });
    expect(await tagsOf(a.id)).toEqual(['javascript']);
    expect(await tagsOf(b.id)).toEqual(['javascript']);
    expect(await tagsOf(c.id)).toEqual(['javascript']);
    expect(await search('tag:js')).toEqual([]);
    expect(await search('tag:javascript')).toEqual(['a', 'b', 'c']);
    expect((await byName('react')).parentId).toBe(target.id);
    expect((await byName('javascript')).count).toBe(3);

    // Only the tag undo endpoint undoes it.
    await expectApiError(
      await client.post(`/api/bookmarks/bulk/${result.operationId}/undo`, {}),
      404,
      'NOT_FOUND',
    );
    expect(await undo(result.operationId)).toEqual({ restored: 2 });
    expect(await tagsOf(a.id)).toEqual(['js']);
    expect((await tagsOf(b.id)).sort()).toEqual(['javascript', 'js']);
    expect(await tagsOf(c.id)).toEqual(['JavaScript-Code']);
    expect((await all()).map((t) => t.name).sort()).toEqual([
      'JavaScript-Code',
      'javascript',
      'js',
      'react',
    ]);
    expect((await byName('react')).parentId).toBe(js.id);
    expect((await byName('js')).id).toBe(js.id);
    expect(await search('tag:js')).toEqual(['a', 'b']);
    await expectApiError(
      await client.post(`/api/tags/operations/${result.operationId}/undo`, {}),
      409,
      'CONFLICT',
    );
    expect(
      db.select().from(auditLog).where(eq(auditLog.id, result.operationId)).get()?.action,
    ).toBe('mergeTags');
  });

  it('merges a parent into its own child without creating a loop', async () => {
    const { create, client, byName, undo } = await setup();
    const top = await create({ name: 'top' });
    const mid = await create({ name: 'mid', parentId: top.id });
    const leaf = await create({ name: 'leaf', parentId: mid.id });
    await create({ name: 'sibling', parentId: top.id });
    // top is merged into leaf: mid (an ancestor of leaf) moves up instead of below leaf.
    const result = tagOperationResponseSchema.parse(
      await (
        await client.post('/api/tags/merge', { sourceIds: [top.id], targetId: leaf.id })
      ).json(),
    );
    expect((await byName('leaf')).parentId).toBe(mid.id);
    expect((await byName('mid')).parentId).toBeNull();
    expect((await byName('sibling')).parentId).toBe(leaf.id);
    await undo(result.operationId);
    expect((await byName('leaf')).parentId).toBe(mid.id);
    expect((await byName('mid')).parentId).toBe(top.id);
    expect((await byName('sibling')).parentId).toBe(top.id);
  });

  it('lifts the target out of a merged parent', async () => {
    const { create, client, byName } = await setup();
    const top = await create({ name: 'top' });
    const leaf = await create({ name: 'leaf', parentId: top.id });
    await client.post('/api/tags/merge', { sourceIds: [top.id], targetId: leaf.id });
    expect((await byName('leaf')).parentId).toBeNull();
  });

  it('rejects merges without another source or with unknown tags', async () => {
    const { create, client } = await setup();
    const a = await create({ name: 'a' });
    await expectApiError(
      await client.post('/api/tags/merge', { sourceIds: [a.id], targetId: a.id }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.post('/api/tags/merge', { sourceIds: ['nope'], targetId: a.id }),
      404,
      'NOT_FOUND',
    );
  });

  it('deletes a tag, moves its children up and undoes it', async () => {
    const { save, create, byName, client, tagsOf, undo, all } = await setup();
    const top = await create({ name: 'top' });
    const bookmark = await save('one', ['dev', 'keep']);
    const dev = await byName('dev');
    await client.patch(`/api/tags/${dev.id}`, { parentId: top.id, color: 'green' });
    await create({ name: 'child', parentId: dev.id });

    const res = await client.delete(`/api/tags/${dev.id}`);
    const result = tagOperationResponseSchema.parse(await res.json());
    expect(result).toMatchObject({ tags: 1, bookmarks: 1 });
    expect(await tagsOf(bookmark.id)).toEqual(['keep']);
    expect((await byName('child')).parentId).toBe(top.id);

    // A tag with the same name blocks the undo until it is gone.
    const clash = await save('two', ['DEV']);
    await expectApiError(
      await client.post(`/api/tags/operations/${result.operationId}/undo`, {}),
      409,
      'CONFLICT',
    );
    await client.patch(`/api/bookmarks/${clash.id}`, { tags: [] });
    await client.delete(`/api/tags/${(await byName('DEV')).id}`);
    expect(await undo(result.operationId)).toEqual({ restored: 1 });
    expect((await tagsOf(bookmark.id)).sort()).toEqual(['dev', 'keep']);
    expect(await byName('dev')).toMatchObject({ id: dev.id, parentId: top.id, color: 'green' });
    expect((await byName('child')).parentId).toBe(dev.id);
    expect((await all()).length).toBe(4);
  });

  it("never touches other users' tags", async () => {
    const { app, db, save, byName, client } = await setup();
    await save('one', ['private']);
    const tag = await byName('private');
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    const own = tagSchema.parse(await (await bob.post('/api/tags', { name: 'mine' })).json());
    await expectApiError(await bob.patch(`/api/tags/${tag.id}`, { name: 'x' }), 404, 'NOT_FOUND');
    await expectApiError(await bob.delete(`/api/tags/${tag.id}`), 404, 'NOT_FOUND');
    await expectApiError(
      await bob.post('/api/tags/merge', { sourceIds: [tag.id], targetId: own.id }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await bob.patch(`/api/tags/${own.id}`, { parentId: tag.id }),
      404,
      'NOT_FOUND',
    );
    const op = tagOperationResponseSchema.parse(
      await (await client.delete(`/api/tags/${tag.id}`)).json(),
    );
    await expectApiError(
      await bob.post(`/api/tags/operations/${op.operationId}/undo`, {}),
      404,
      'NOT_FOUND',
    );
  });
});
