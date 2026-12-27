import {
  allHighlightsResponseSchema,
  bookmarkSchema,
  highlightListResponseSchema,
  highlightSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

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
  const highlight = async (bookmarkId: string, body: Record<string, unknown>) => {
    const res = await client.post(`/api/bookmarks/${bookmarkId}/highlights`, body);
    expect(res.status).toBe(201);
    return highlightSchema.parse(await res.json());
  };
  return { ...ctx, client, save, highlight };
}

describe('highlights', () => {
  it('creates, lists in reading order, updates and deletes', async () => {
    const { client, save, highlight } = await setup();
    const page = await save('Article');
    const later = await highlight(page.id, {
      text: 'second point',
      prefix: 'and the ',
      suffix: '.',
      position: 400,
    });
    const first = await highlight(page.id, {
      text: 'first point',
      position: 20,
      color: 'blue',
      note: 'why',
    });
    expect(later).toMatchObject({ color: 'yellow', note: '', prefix: 'and the ' });

    const list = highlightListResponseSchema.parse(
      await (await client.get(`/api/bookmarks/${page.id}/highlights`)).json(),
    );
    expect(list.items.map((h) => h.id)).toEqual([first.id, later.id]);

    const updated = highlightSchema.parse(
      await (
        await client.patch(`/api/highlights/${later.id}`, { color: 'pink', note: '**Key**' })
      ).json(),
    );
    expect(updated).toMatchObject({ color: 'pink', note: '**Key**' });
    expect((await client.delete(`/api/highlights/${first.id}`)).status).toBe(204);
    await expectApiError(await client.delete(`/api/highlights/${first.id}`), 404, 'NOT_FOUND');
  });

  it('does not add a twin when the same passage is highlighted again', async () => {
    const { client, save, highlight } = await setup();
    const page = await save('Twice');
    const passage = { text: 'the point', prefix: 'this is ', suffix: '.', position: 40 };
    const first = await highlight(page.id, { ...passage, note: 'keep me' });
    const again = await client.post(`/api/bookmarks/${page.id}/highlights`, {
      ...passage,
      color: 'green',
    });
    expect(again.status).toBe(200);
    expect(highlightSchema.parse(await again.json())).toMatchObject({
      id: first.id,
      color: 'green',
      note: 'keep me',
    });
    // The same words elsewhere are another passage.
    await highlight(page.id, { ...passage, prefix: 'not ', position: 90 });
    const list = highlightListResponseSchema.parse(
      await (await client.get(`/api/bookmarks/${page.id}/highlights`)).json(),
    );
    expect(list.items).toHaveLength(2);
  });

  it('validates input', async () => {
    const { client, save } = await setup();
    const page = await save('Article');
    for (const body of [
      { text: '', position: 0 },
      { text: 'x', position: -1 },
      { text: 'x', position: 0, color: 'orange' },
      { text: 'x'.repeat(5001), position: 0 },
    ]) {
      await expectApiError(
        await client.post(`/api/bookmarks/${page.id}/highlights`, body),
        400,
        'VALIDATION_FAILED',
      );
    }
  });

  it('lists all highlights with filters, newest first, without the trash', async () => {
    const { client, save, highlight } = await setup();
    const a = await save('Alpha');
    const b = await save('Beta');
    await highlight(a.id, { text: 'Sourdough needs time', position: 0, color: 'green' });
    await highlight(b.id, { text: 'Rust is fast', position: 0, note: 'about SOURDOUGH too' });
    const newest = await highlight(b.id, { text: 'Gardening tips', position: 50 });

    const all = async (query = '') =>
      allHighlightsResponseSchema.parse(await (await client.get(`/api/highlights${query}`)).json());
    const everything = await all();
    expect(everything.items[0]).toMatchObject({ id: newest.id, bookmark: { title: 'Beta' } });
    expect(everything.items).toHaveLength(3);
    expect((await all('?q=sourdough')).items.map((h) => h.text).sort()).toEqual([
      'Rust is fast',
      'Sourdough needs time',
    ]);
    expect((await all('?color=green')).items.map((h) => h.text)).toEqual(['Sourdough needs time']);
    expect((await all('?q=100%25')).items).toEqual([]);
    const paged = await all('?limit=2');
    expect(paged.items).toHaveLength(2);
    expect((await all(`?limit=2&cursor=${paged.nextCursor ?? ''}`)).items).toHaveLength(1);

    await client.delete(`/api/bookmarks/${b.id}`);
    expect((await all()).items.map((h) => h.bookmark.title)).toEqual(['Alpha']);
  });

  it("keeps other users' highlights private", async () => {
    const { app, db, client, save, highlight } = await setup();
    const page = await save('Article');
    const mine = await highlight(page.id, { text: 'mine', position: 0 });
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await bob.get(`/api/bookmarks/${page.id}/highlights`), 404, 'NOT_FOUND');
    await expectApiError(
      await bob.post(`/api/bookmarks/${page.id}/highlights`, { text: 'x', position: 0 }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await bob.patch(`/api/highlights/${mine.id}`, { note: 'x' }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(await bob.delete(`/api/highlights/${mine.id}`), 404, 'NOT_FOUND');
    const bobs = allHighlightsResponseSchema.parse(await (await bob.get('/api/highlights')).json());
    expect(bobs.items).toEqual([]);
    expect((await client.get(`/api/bookmarks/${page.id}/highlights`)).status).toBe(200);
  });
});
