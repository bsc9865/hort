import { archives, ensureSearchIndex, snapshots, eq } from '@hort/db';
import { bookmarkListResponseSchema, bookmarkSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { createClient, createTestApp } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const save = async (title: string) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', {
          url: `https://${title.toLowerCase()}.example/`,
          title,
        })
      ).json(),
    );
  /** Stores an archive with this page text, as the archiver would. */
  const archive = (bookmarkId: string, text: string) => {
    ctx.db.transaction((tx) => {
      tx.delete(snapshots).where(eq(snapshots.bookmarkId, bookmarkId)).run();
      tx.insert(snapshots)
        .values({
          bookmarkId,
          kind: 'html',
          file: `xx/${bookmarkId}.html`,
          mimeType: 'text/html',
          size: text.length,
          contentHash: bookmarkId,
          text,
        })
        .run();
      tx.insert(archives)
        .values({ bookmarkId, state: 'done', archivedAt: new Date() })
        .onConflictDoNothing()
        .run();
    });
  };
  const search = async (q: string) =>
    bookmarkListResponseSchema.parse(
      await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json(),
    );
  return { ...ctx, client, save, archive, search };
}

describe('search in archived text', () => {
  it('finds words that only occur in the archived page, with an excerpt', async () => {
    const { save, archive, search } = await setup();
    const page = await save('Cooking');
    await save('Gardening');
    archive(page.id, 'A long article about sourdough starters and the perfect crust of bread.');

    const result = await search('sourdough');
    expect(result.items.map((item) => item.title)).toEqual(['Cooking']);
    expect(result.highlights[page.id]?.content).toContain('\u0002sourdough\u0003');
    expect(result.highlights[page.id]?.title).toBe('Cooking');
  });

  it('ranks title matches above matches in the archived text', async () => {
    const { save, archive, search } = await setup();
    const mention = await save('Recipes');
    const titled = await save('Sourdough');
    archive(mention.id, 'Sourdough is mentioned here once among many other words of the page.');
    const result = await search('sourdough');
    expect(result.items.map((item) => item.id)).toEqual([titled.id, mention.id]);
    // No excerpt when only the title matched.
    expect(result.highlights[titled.id]?.content).toBeNull();
  });

  it('archive:only and archive:no limit where words are searched', async () => {
    const { save, archive, search } = await setup();
    const inText = await save('Notes');
    const inTitle = await save('Sourdough');
    archive(inText.id, 'all about sourdough');
    expect((await search('sourdough archive:only')).items.map((i) => i.id)).toEqual([inText.id]);
    expect((await search('sourdough archive:no')).items.map((i) => i.id)).toEqual([inTitle.id]);
    expect((await search('is:archived')).items.map((i) => i.id)).toEqual([inText.id]);
    expect((await search('-is:archived')).items.map((i) => i.id)).toEqual([inTitle.id]);
  });

  it('follows re-archiving and deletion', async () => {
    const { client, save, archive, search, db } = await setup();
    const page = await save('Page');
    archive(page.id, 'first version mentions zeppelins');
    archive(page.id, 'second version mentions submarines');
    expect((await search('zeppelins')).items).toEqual([]);
    expect((await search('submarines')).items.map((i) => i.id)).toEqual([page.id]);
    db.delete(snapshots).where(eq(snapshots.bookmarkId, page.id)).run();
    expect((await search('submarines')).items).toEqual([]);

    archive(page.id, 'third version mentions balloons');
    await client.delete(`/api/bookmarks/${page.id}`);
    await client.delete(`/api/trash/${page.id}`);
    expect((await search('balloons')).items).toEqual([]);
  });

  it('keeps the archived text when the index is rebuilt', async () => {
    const { save, archive, search, db } = await setup();
    const page = await save('Page');
    archive(page.id, 'text about lighthouses');
    db.$client.exec('DELETE FROM bookmarks_fts');
    expect(ensureSearchIndex(db)).toEqual({ triggersPresent: true, rebuilt: true });
    expect((await search('lighthouses')).items.map((i) => i.id)).toEqual([page.id]);
  });
});
