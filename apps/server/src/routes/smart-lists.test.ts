import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  collectionListResponseSchema,
  collectionSummarySchema,
  exportV1Schema,
} from '@hort/shared';
import { users } from '@hort/db';
import { describe, expect, it } from 'vitest';
import { applyHortImport } from '../imports/hort-json.js';
import { createClient, createTestApp, expectApiError, ORIGIN } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const collection = async (body: Record<string, unknown>) =>
    collectionSummarySchema.parse(await (await client.post('/api/collections', body)).json());
  const save = async (title: string, tags: string[] = [], extra: Record<string, unknown> = {}) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', {
          url: `https://${title}.example/`,
          title,
          tags,
          ...extra,
        })
      ).json(),
    );
  const titlesIn = async (collectionId: string, q = '') =>
    bookmarkListResponseSchema
      .parse(
        await (
          await client.get(
            `/api/bookmarks?collectionId=${collectionId}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
          )
        ).json(),
      )
      .items.map((b) => b.title)
      .sort();
  const summary = async (id: string) =>
    collectionListResponseSchema
      .parse(await (await client.get('/api/collections')).json())
      .items.find((c) => c.id === id);
  return { ...ctx, client, collection, save, titlesIn, summary };
}

describe('smart lists', () => {
  it('shows the results of the saved search, live, with a count', async () => {
    const { collection, save, titlesIn, summary, client } = await setup();
    await save('alpha', ['rust']);
    const beta = await save('beta', ['rust']);
    await save('gamma', ['go']);
    const smart = await collection({ name: 'Rust', smartQuery: 'tag:rust' });
    expect(smart).toMatchObject({ smartQuery: 'tag:rust', bookmarkCount: 2 });
    expect(await titlesIn(smart.id)).toEqual(['alpha', 'beta']);

    // Dynamic: new and changed bookmarks show up without touching the list.
    await save('delta', ['rust']);
    await client.patch(`/api/bookmarks/${beta.id}`, { tags: ['go'] });
    expect(await titlesIn(smart.id)).toEqual(['alpha', 'delta']);
    expect((await summary(smart.id))?.bookmarkCount).toBe(2);

    // Trash stays out unless the search asks for it.
    await client.delete(`/api/bookmarks/${beta.id}`);
    const trash = await collection({ name: 'Trash', smartQuery: 'is:trashed' });
    expect(await titlesIn(trash.id)).toEqual(['beta']);

    // A search typed on top replaces the saved one (the web app sends both combined).
    expect(await titlesIn(smart.id, 'tag:rust alpha')).toEqual(['alpha']);
  });

  it('changes the search of a smart list, but never turns a collection into one', async () => {
    const { collection, client, titlesIn, save } = await setup();
    await save('alpha', ['rust']);
    await save('gamma', ['go']);
    const smart = await collection({ name: 'Lang', smartQuery: 'tag:rust' });
    const changed = collectionSummarySchema.parse(
      await (await client.patch(`/api/collections/${smart.id}`, { smartQuery: 'tag:go' })).json(),
    );
    expect(changed.smartQuery).toBe('tag:go');
    expect(await titlesIn(smart.id)).toEqual(['gamma']);

    const normal = await collection({ name: 'Normal' });
    expect(normal.smartQuery).toBeNull();
    await expectApiError(
      await client.patch(`/api/collections/${normal.id}`, { smartQuery: 'tag:go' }),
      400,
      'VALIDATION_FAILED',
    );
    for (const smartQuery of ['', '   ', '-']) {
      await expectApiError(
        await client.post('/api/collections', { name: 'Empty', smartQuery }),
        400,
        'VALIDATION_FAILED',
      );
    }
  });

  it('holds no bookmarks and no sub-collections', async () => {
    const { collection, client, save } = await setup();
    const smart = await collection({ name: 'Smart', smartQuery: 'is:unread' });
    const normal = await collection({ name: 'Normal' });
    const bookmark = await save('alpha');

    await expectApiError(
      await client.post('/api/bookmarks', { url: 'https://x.example/', collectionIds: [smart.id] }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.patch(`/api/bookmarks/${bookmark.id}`, { collectionIds: [smart.id] }),
      400,
      'VALIDATION_FAILED',
    );
    for (const type of ['move', 'addToCollection']) {
      const refused = await expectApiError(
        await client.post('/api/bookmarks/bulk', {
          ids: [bookmark.id],
          action: { type, collectionId: smart.id },
        }),
        400,
        'VALIDATION_FAILED',
      );
      expect(refused.error.message).toMatch(/smart lists/i);
    }
    await expectApiError(
      await client.post('/api/collections', { name: 'Child', parentId: smart.id }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.patch(`/api/collections/${normal.id}`, { parentId: smart.id }),
      400,
      'VALIDATION_FAILED',
    );
    // A smart list itself may live inside a normal collection.
    const nested = collectionSummarySchema.parse(
      await (await client.patch(`/api/collections/${smart.id}`, { parentId: normal.id })).json(),
    );
    expect(nested.path).toBe('Normal / Smart');
  });

  it('cannot be shared, publicly or with people', async () => {
    const { collection, client } = await setup();
    const smart = await collection({ name: 'Smart', smartQuery: 'is:unread' });
    await expectApiError(
      await client.post('/api/shares', { kind: 'collection', targetId: smart.id }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.post(`/api/collections/${smart.id}/members`, { email: 'bob@example.org' }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('does not reuse a smart list as an import folder', async () => {
    const { collection, client, app } = await setup();
    await collection({ name: 'Reading', smartQuery: 'is:unread' });
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
<DT><H3>Reading</H3>
<DL><p><DT><A HREF="https://imported.example/">Imported</A></DL><p>
</DL><p>`;
    const form = new FormData();
    form.set('file', new File([html], 'bookmarks.html', { type: 'text/html' }));
    const response = await app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: {
        cookie: [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        origin: ORIGIN,
      },
      body: form,
    });
    expect(response.status).toBe(200);
    const items = collectionListResponseSchema.parse(
      await (await client.get('/api/collections')).json(),
    ).items;
    expect(items.filter((c) => c.name === 'Reading').map((c) => c.smartQuery)).toEqual([
      'is:unread',
      null,
    ]);
  });

  it('does not map a folder of a JSON backup onto a smart list of the same name', async () => {
    const { collection, client, db } = await setup();
    await collection({ name: 'Reading', smartQuery: 'is:unread' });
    const user = db.select().from(users).get();
    const file = {
      format: 'hort-export',
      version: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      app: { name: 'Hort', version: '1' },
      account: { locale: 'en', settings: {} },
      tags: [],
      collections: [
        {
          id: 'c1',
          parentId: null,
          name: 'Reading',
          icon: null,
          color: null,
          sortOrder: 0,
          isSmart: false,
          smartQuery: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      bookmarks: [],
      dashboard: { tabs: [] },
    };
    applyHortImport(db, user?.id ?? '', exportV1Schema.parse(file), { skipDuplicates: true });
    const items = collectionListResponseSchema.parse(
      await (await client.get('/api/collections')).json(),
    ).items;
    expect(items.filter((c) => c.name === 'Reading').map((c) => c.smartQuery)).toEqual([
      'is:unread',
      null,
    ]);
  });
});
