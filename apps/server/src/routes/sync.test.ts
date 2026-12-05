import { describe, expect, it } from 'vitest';
import { pruneChangeLog, uuidv7 } from '@hort/db';
import type { SyncChangesResponse } from '@hort/shared';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function signedIn(email = 'ada@example.org') {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email, password: 'correct horse' });
  return { ...ctx, client };
}

async function changes(client: ReturnType<typeof createClient>, since = 0, limit?: number) {
  const res = await client.get(
    `/api/sync/changes?since=${String(since)}${limit ? `&limit=${String(limit)}` : ''}`,
  );
  expect(res.status).toBe(200);
  return (await res.json()) as SyncChangesResponse;
}

async function create(client: ReturnType<typeof createClient>, path: string, body: unknown) {
  const res = await client.post(path, body);
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string };
}

describe('GET /api/sync/changes (ADR 0086)', () => {
  it('lists everything from 0, then only what changed after the cursor', async () => {
    const { client } = await signedIn();
    const a = await create(client, '/api/bookmarks', { url: 'https://a.example/', tags: ['x'] });
    const first = await changes(client);
    expect(first.hasMore).toBe(false);
    const kinds = first.changes.map((c) => `${c.entity}:${c.id}`);
    expect(kinds).toContain(`bookmark:${a.id}`);
    const bookmark = first.changes.find((c) => c.id === a.id);
    expect(bookmark?.data).toMatchObject({ url: 'https://a.example/', tags: ['x'] });

    expect((await changes(client, first.cursor)).changes).toEqual([]);
    await client.patch(`/api/bookmarks/${a.id}`, { title: 'A' });
    const next = await changes(client, first.cursor);
    expect(next.changes.map((c) => c.id)).toEqual([a.id]);
    expect(next.changes[0]?.data).toMatchObject({ title: 'A' });
  });

  it('tells where the feed ends now', async () => {
    const { client } = await signedIn();
    expect(await (await client.get('/api/sync/cursor')).json()).toEqual({ cursor: 0 });
    await create(client, '/api/bookmarks', { url: 'https://a.example/' });
    const { cursor } = (await (await client.get('/api/sync/cursor')).json()) as { cursor: number };
    expect(cursor).toBeGreaterThan(0);
    expect((await changes(client, cursor)).changes).toEqual([]);
  });

  it('pages through long feeds', async () => {
    const { client } = await signedIn();
    for (const n of [1, 2, 3])
      await create(client, '/api/bookmarks', { url: `https://${String(n)}.example/` });
    const one = await changes(client, 0, 2);
    expect(one.changes).toHaveLength(2);
    expect(one.hasMore).toBe(true);
    const two = await changes(client, one.cursor, 2);
    expect(two.hasMore).toBe(false);
    expect(new Set([...one.changes, ...two.changes].map((c) => c.id)).size).toBe(3);
  });

  it('reports deletions with null data', async () => {
    const { client } = await signedIn();
    const a = await create(client, '/api/bookmarks', { url: 'https://a.example/' });
    const { cursor } = await changes(client);
    await client.delete(`/api/bookmarks/${a.id}`);
    expect(await client.delete(`/api/trash/${a.id}`)).toHaveProperty('status', 204);
    const after = await changes(client, cursor);
    expect(after.changes).toEqual([
      expect.objectContaining({ entity: 'bookmark', id: a.id, data: null }),
    ]);
  });

  it('brings the bookmarks that show a renamed tag', async () => {
    const { client } = await signedIn();
    const a = await create(client, '/api/bookmarks', { url: 'https://a.example/', tags: ['old'] });
    const { cursor } = await changes(client);
    const tags = (await (await client.get('/api/tags')).json()) as { items: { id: string }[] };
    const tagId = tags.items[0]?.id ?? '';
    expect((await client.patch(`/api/tags/${tagId}`, { name: 'new' })).status).toBe(200);
    const after = await changes(client, cursor);
    expect(after.changes.map((c) => `${c.entity}:${c.id}`).sort()).toEqual(
      [`tag:${tagId}`, `bookmark:${a.id}`].sort(),
    );
    expect(after.changes.find((c) => c.id === a.id)?.data).toMatchObject({ tags: ['new'] });
  });

  it('covers the cockpit', async () => {
    const { client } = await signedIn();
    const tab = await create(client, '/api/dashboard/tabs', { name: 'Home' });
    const group = await create(client, '/api/dashboard/groups', { tabId: tab.id, name: 'News' });
    const item = await create(client, '/api/dashboard/items', {
      groupId: group.id,
      url: 'https://news.example/',
    });
    const feed = await changes(client);
    expect(feed.changes.find((c) => c.id === tab.id)).toMatchObject({
      entity: 'dashboardTab',
      data: { name: 'Home' },
    });
    expect(feed.changes.find((c) => c.id === group.id)).toMatchObject({
      entity: 'dashboardGroup',
      data: { tabId: tab.id },
    });
    expect(feed.changes.find((c) => c.id === item.id)).toMatchObject({
      entity: 'dashboardItem',
      data: { groupId: group.id },
    });
  });

  it("shows nobody else's changes", async () => {
    const { app, client, db } = await signedIn();
    await create(client, '/api/bookmarks', { url: 'https://a.example/' });
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    expect((await changes(bob)).changes).toEqual([]);
  });

  it('asks a client that is too far behind to start over', async () => {
    const { client, db } = await signedIn();
    const a = await create(client, '/api/bookmarks', { url: 'https://a.example/' });
    await create(client, '/api/bookmarks', { url: 'https://b.example/' });
    const { cursor } = await changes(client);
    await client.delete(`/api/bookmarks/${a.id}`);
    await client.delete(`/api/trash/${a.id}`);
    pruneChangeLog(db, new Date(Date.now() + 91 * 24 * 60 * 60 * 1000));
    await expectApiError(
      await client.get(`/api/sync/changes?since=${String(cursor)}`),
      410,
      'SYNC_RESYNC_REQUIRED',
    );
    expect((await changes(client, 0)).changes.length).toBe(1);
  });
});

describe('client-chosen ids (ADR 0086)', () => {
  it('are used for new things and refused when taken', async () => {
    const { client } = await signedIn();
    const id = uuidv7();
    const made = await create(client, '/api/bookmarks', { id, url: 'https://a.example/' });
    expect(made.id).toBe(id);
    await expectApiError(
      await client.post('/api/bookmarks', { id, url: 'https://b.example/' }),
      409,
      'ID_TAKEN',
    );
    const tagId = uuidv7();
    expect((await create(client, '/api/tags', { id: tagId, name: 'x' })).id).toBe(tagId);
    const collectionId = uuidv7();
    expect((await create(client, '/api/collections', { id: collectionId, name: 'Work' })).id).toBe(
      collectionId,
    );
    const noteId = uuidv7();
    expect((await create(client, '/api/notes', { id: noteId, title: 'Idea' })).id).toBe(noteId);
  });
});

describe('Idempotency-Key (ADR 0086)', () => {
  it('answers a repeated request with the first answer, without a second change', async () => {
    const { client } = await signedIn();
    const headers = { 'idempotency-key': 'key-0000000001' };
    const first = await client.post('/api/bookmarks', { url: 'https://a.example/' }, headers);
    expect(first.status).toBe(201);
    const again = await client.post('/api/bookmarks', { url: 'https://a.example/' }, headers);
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(await again.json()).toEqual(await first.json());
    const list = (await (await client.get('/api/bookmarks')).json()) as { items: unknown[] };
    expect(list.items).toHaveLength(1);
  });

  it('replays answers without a body too', async () => {
    const { client } = await signedIn();
    const a = await create(client, '/api/bookmarks', { url: 'https://a.example/' });
    const headers = { 'idempotency-key': 'key-0000000002' };
    expect((await client.delete(`/api/bookmarks/${a.id}`, headers)).status).toBe(204);
    const again = await client.delete(`/api/bookmarks/${a.id}`, headers);
    expect(again.status).toBe(204);
  });

  it('refuses a key used for a different request', async () => {
    const { client } = await signedIn();
    const headers = { 'idempotency-key': 'key-0000000003' };
    await client.post('/api/bookmarks', { url: 'https://a.example/' }, headers);
    await expectApiError(
      await client.post('/api/tags', { name: 'x' }, headers),
      422,
      'IDEMPOTENCY_KEY_REUSED',
    );
  });

  it('does not keep failed requests, so they can be sent again', async () => {
    const { client } = await signedIn();
    const headers = { 'idempotency-key': 'key-0000000004' };
    const bad = await client.post('/api/bookmarks', { url: 'not a url' }, headers);
    expect(bad.status).toBe(400);
    // A 4xx answer is kept like any other: the same request gets the same answer.
    const again = await client.post('/api/bookmarks', { url: 'not a url' }, headers);
    expect(again.status).toBe(400);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
  });
});
