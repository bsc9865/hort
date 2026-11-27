import { describe, expect, it } from 'vitest';
import { fakeFetch, sampleBookmark } from '../test/fake-api.js';
import { HortClient, HortError } from './client.js';

const connection = { serverUrl: 'https://hort.example.org', token: 'hort_secret' };

describe('HortClient', () => {
  it('sends the token, never cookies, and validates responses', async () => {
    const { fetchImpl, calls } = fakeFetch({
      'GET /bookmarks/lookup': () => ({ status: 200, body: { bookmark: sampleBookmark() } }),
    });
    const client = new HortClient(connection, fetchImpl);
    const found = await client.lookup('https://example.org/page?a=1&b=2');
    expect(found?.id).toBe('b1');
    expect(calls[0]?.path).toBe(
      '/bookmarks/lookup?url=https%3A%2F%2Fexample.org%2Fpage%3Fa%3D1%26b%3D2',
    );
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer hort_secret');
    const init = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock
      .calls[0]?.[1];
    expect(init?.credentials).toBe('omit');
  });

  it('maps API errors, network failures and unexpected responses', async () => {
    const { fetchImpl } = fakeFetch({
      'GET /auth/me': () => ({
        status: 401,
        body: { error: { code: 'UNAUTHORIZED', message: 'Invalid or expired API token' } },
      }),
      'GET /collections': () => ({ status: 200, body: { nope: true } }),
    });
    const client = new HortClient(connection, fetchImpl);
    await expect(client.me()).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
    await expect(client.collections()).rejects.toMatchObject({ code: 'INTERNAL' });

    const offline = new HortClient(connection, () => Promise.reject(new TypeError('offline')));
    const error: unknown = await offline.me().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HortError);
    expect(error).toMatchObject({ code: 'NETWORK' });
  });

  it('treats "already in this group" as success', async () => {
    const { fetchImpl } = fakeFetch({
      'POST /dashboard/items': () => ({
        status: 409,
        body: { error: { code: 'CONFLICT', message: 'already there' } },
      }),
    });
    await expect(new HortClient(connection, fetchImpl).addToGroup('g1', 'b1')).resolves.toBe(
      undefined,
    );
  });

  it('offers only collections that can hold bookmarks, also from older servers', async () => {
    const base = { parentId: null, color: null, bookmarkCount: 0 };
    const { fetchImpl } = fakeFetch({
      'GET /collections': () => ({
        status: 200,
        body: {
          items: [
            { ...base, id: 'c1', name: 'Old server', path: 'Old server' },
            { ...base, id: 'c2', name: 'Normal', path: 'Normal', memberCount: 1, smartQuery: null },
            {
              ...base,
              id: 'c3',
              name: 'Unread',
              path: 'Unread',
              memberCount: 0,
              smartQuery: 'is:unread',
            },
          ],
        },
      }),
    });
    const items = await new HortClient(connection, fetchImpl).collections();
    expect(items.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(items[0]).toMatchObject({ memberCount: 0, smartQuery: null });
  });
});
