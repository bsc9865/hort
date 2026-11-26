import {
  bookmarkLookupManyResponseSchema,
  bookmarkSchema,
  collectionListResponseSchema,
  createBookmarksBatchResponseSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const batch = async (body: Record<string, unknown>) => {
    const res = await client.post('/api/bookmarks/batch', body);
    expect(res.status).toBe(201);
    return createBookmarksBatchResponseSchema.parse(await res.json());
  };
  const get = async (id: string) =>
    bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json());
  return { ...ctx, client, batch, get };
}

describe('batch save', () => {
  it('saves many links with tags into a new collection and skips duplicates', async () => {
    const { client, batch, get } = await setup();
    await client.post('/api/bookmarks', { url: 'https://example.org/known' });

    const result = await batch({
      items: [
        { url: 'https://example.org/a', title: 'A' },
        { url: 'https://www.example.org/known/' },
        { url: 'https://example.org/b', title: 'B' },
        { url: 'https://example.org/a#again' },
      ],
      tags: ['session'],
      newCollectionName: 'Tabs of today',
      source: 'extension',
    });
    expect(result.createdIds).toHaveLength(2);
    expect(result.skipped).toBe(2);
    expect(result.collectionId).not.toBeNull();

    const first = await get(result.createdIds[0] ?? '');
    expect(first).toMatchObject({
      title: 'A',
      tags: ['session'],
      collectionPaths: ['Tabs of today'],
      source: 'extension',
      metadataState: 'pending',
    });
    const collections = collectionListResponseSchema.parse(
      await (await client.get('/api/collections')).json(),
    );
    expect(collections.items.find((c) => c.id === result.collectionId)?.bookmarkCount).toBe(2);
  });

  it('keeps duplicates when asked and validates collections', async () => {
    const { client, batch } = await setup();
    await client.post('/api/bookmarks', { url: 'https://example.org/known' });
    const result = await batch({
      items: [{ url: 'https://example.org/known' }],
      skipDuplicates: false,
    });
    expect(result).toMatchObject({ skipped: 0, collectionId: null });
    expect(result.createdIds).toHaveLength(1);

    await expectApiError(
      await client.post('/api/bookmarks/batch', {
        items: [{ url: 'https://example.org/x' }],
        collectionIds: ['nope'],
      }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.post('/api/bookmarks/batch', { items: [{ url: 'javascript:alert(1)' }] }),
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('lookup many', () => {
  it("reports which URLs are saved, only for the user's own bookmarks", async () => {
    const { app, db, client } = await setup();
    const saved = bookmarkSchema.parse(
      await (await client.post('/api/bookmarks', { url: 'https://example.org/known' })).json(),
    );
    const urls = ['http://example.org/known/', 'https://example.org/new'];
    const res = await client.post('/api/bookmarks/lookup', { urls });
    expect(bookmarkLookupManyResponseSchema.parse(await res.json())).toEqual({
      matches: [{ url: 'http://example.org/known/', bookmarkId: saved.id }],
    });

    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    const other = await bob.post('/api/bookmarks/lookup', { urls });
    expect(bookmarkLookupManyResponseSchema.parse(await other.json())).toEqual({ matches: [] });
  });
});
