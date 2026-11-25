import { bookmarkTags, eq } from '@hort/db';
import { bookmarkListResponseSchema, bookmarkSchema, tagListResponseSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp } from '../test/harness.js';

async function signedIn() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const save = async (title: string, tags: string[]) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: `https://${title}.example/`, title, tags })
      ).json(),
    );
  const suggest = async (q: string) =>
    tagListResponseSchema
      .parse(await (await client.get(`/api/tags?q=${encodeURIComponent(q)}`)).json())
      .items.map((t) => `${t.name}:${String(t.count)}`);
  return { ...ctx, client, save, suggest };
}

describe('bookmark tags', () => {
  it('sets tags on create, reusing existing ones case-insensitively (Unicode too)', async () => {
    const { save, suggest } = await signedIn();
    const first = await save('one', ['Funk', 'Ärger', 'funk']);
    expect(first.tags).toEqual(['Funk', 'Ärger']);
    const second = await save('two', ['FUNK', 'ärger', 'neu']);
    expect(second.tags).toEqual(['Funk', 'neu', 'Ärger']);
    expect(await suggest('')).toEqual(['Ärger:2', 'Funk:2', 'neu:1']);
  });

  it('replaces tags on update and keeps them when the field is omitted', async () => {
    const { client, save } = await signedIn();
    const bookmark = await save('one', ['a', 'b']);
    const patch = async (body: unknown) =>
      bookmarkSchema.parse(
        await (await client.patch(`/api/bookmarks/${bookmark.id}`, body)).json(),
      );
    expect((await patch({ title: 'renamed' })).tags).toEqual(['a', 'b']);
    const updated = await patch({ tags: ['b', 'c'] });
    expect(updated.tags).toEqual(['b', 'c']);
    expect(Date.parse(updated.updatedAt)).toBeGreaterThanOrEqual(Date.parse(bookmark.updatedAt));
    expect((await patch({ tags: [] })).tags).toEqual([]);
  });

  it('rejects invalid tag lists', async () => {
    const { client } = await signedIn();
    for (const tags of [
      ['  '],
      ['x'.repeat(101)],
      Array.from({ length: 101 }, (_, i) => `t${String(i)}`),
    ]) {
      const res = await client.post('/api/bookmarks', { url: 'https://x.example/', tags });
      expect(res.status).toBe(400);
    }
  });

  it('tags are searchable right away', async () => {
    const { client, save } = await signedIn();
    const bookmark = await save('one', []);
    await client.patch(`/api/bookmarks/${bookmark.id}`, { tags: ['kurzwelle'] });
    const res = bookmarkListResponseSchema.parse(
      await (await client.get(`/api/bookmarks?q=${encodeURIComponent('tag:kurzwelle')}`)).json(),
    );
    expect(res.items.map((b) => b.id)).toEqual([bookmark.id]);
  });
});

describe('GET /tags', () => {
  it('suggests by prefix and word start, exact first, then by use; trash not counted', async () => {
    const { client, save, suggest } = await signedIn();
    await save('a', ['radio', 'ham radio', 'radioactive']);
    await save('b', ['radioactive', 'radar']);
    const trashed = await save('c', ['radar', 'radar']);
    await client.delete(`/api/bookmarks/${trashed.id}`);

    expect(await suggest('radio')).toEqual(['radio:1', 'radioactive:2', 'ham radio:1']);
    expect(await suggest('RAD')).toEqual(['radioactive:2', 'radar:1', 'radio:1', 'ham radio:1']);
    expect(await suggest('zzz')).toEqual([]);
  });

  it("only lists the user's own tags", async () => {
    const { app, db, save } = await signedIn();
    await save('a', ['secret']);
    setRegistrationOpen(db, true);
    const other = createClient(app);
    await other.post('/api/auth/register', { email: 'eve@example.org', password: 'correct horse' });
    const res = tagListResponseSchema.parse(await (await other.get('/api/tags')).json());
    expect(res.items).toEqual([]);
    expect(
      db.select().from(bookmarkTags).where(eq(bookmarkTags.origin, 'user')).all(),
    ).toHaveLength(1);
  });
});
