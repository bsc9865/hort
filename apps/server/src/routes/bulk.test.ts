import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  bulkResponseSchema,
  collectionSummarySchema,
  undoResponseSchema,
  type BulkAction,
} from '@hort/shared';
import { auditLog, eq, tags } from '@hort/db';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { purgeExpiredAuditLog, undoBulkAction } from '../bookmarks/bulk.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const save = async (title: string, extra: Record<string, unknown> = {}) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: `https://${title}.example/`, title, ...extra })
      ).json(),
    );
  const collection = async (name: string) =>
    collectionSummarySchema.parse(
      await (await client.post('/api/collections', { name, parentId: null })).json(),
    );
  const get = async (id: string) =>
    bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json());
  const bulk = async (ids: string[], action: BulkAction) => {
    const res = await client.post('/api/bookmarks/bulk', { ids, action });
    expect(res.status).toBe(200);
    return bulkResponseSchema.parse(await res.json());
  };
  const undo = async (operationId: string | null) => {
    const res = await client.post(`/api/bookmarks/bulk/${operationId ?? ''}/undo`);
    expect(res.status).toBe(200);
    return undoResponseSchema.parse(await res.json());
  };
  return { ...ctx, client, save, collection, get, bulk, undo };
}

describe('bulk tags', () => {
  it('adds tags to every bookmark, reusing existing tags case-insensitively', async () => {
    const { save, bulk, get } = await setup();
    const a = await save('a', { tags: ['Radio'] });
    const b = await save('b');
    const result = await bulk([a.id, b.id], { type: 'addTags', tags: ['radio', 'Funk'] });
    expect(result.affected).toBe(2);
    expect((await get(a.id)).tags).toEqual(['Funk', 'Radio']);
    expect((await get(b.id)).tags).toEqual(['Funk', 'Radio']);
  });

  it('removes and replaces tags, and undo restores the previous tags', async () => {
    const { save, bulk, get, undo } = await setup();
    const a = await save('a', { tags: ['one', 'two'] });
    const b = await save('b', { tags: ['two', 'three'] });

    const removed = await bulk([a.id, b.id], { type: 'removeTags', tags: ['TWO'] });
    expect((await get(a.id)).tags).toEqual(['one']);
    expect((await get(b.id)).tags).toEqual(['three']);

    const replaced = await bulk([a.id, b.id], { type: 'setTags', tags: ['new'] });
    expect((await get(a.id)).tags).toEqual(['new']);
    expect((await get(b.id)).tags).toEqual(['new']);

    expect(await undo(replaced.operationId)).toEqual({ restored: 2 });
    expect((await get(a.id)).tags).toEqual(['one']);
    await undo(removed.operationId);
    expect((await get(a.id)).tags).toEqual(['one', 'two']);
    expect((await get(b.id)).tags).toEqual(['three', 'two']);
  });

  it('keeps search in sync with bulk tag changes', async () => {
    const { client, save, bulk } = await setup();
    const a = await save('a');
    await bulk([a.id], { type: 'addTags', tags: ['zebra'] });
    const found = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks?q=tag:zebra')).json(),
    );
    expect(found.items.map((item) => item.id)).toEqual([a.id]);
  });

  it('rejects an empty tag list for add and remove', async () => {
    const { client, save } = await setup();
    const a = await save('a');
    await expectApiError(
      await client.post('/api/bookmarks/bulk', {
        ids: [a.id],
        action: { type: 'addTags', tags: [] },
      }),
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('bulk collections', () => {
  it('moves bookmarks into one collection and undo puts them back', async () => {
    const { save, collection, bulk, get, undo } = await setup();
    const work = await collection('Work');
    const home = await collection('Home');
    const a = await save('a', { collectionIds: [work.id, home.id] });
    const b = await save('b');

    const moved = await bulk([a.id, b.id], { type: 'move', collectionId: home.id });
    expect((await get(a.id)).collections.map((c) => c.id)).toEqual([home.id]);
    expect((await get(b.id)).collections.map((c) => c.id)).toEqual([home.id]);

    await undo(moved.operationId);
    expect((await get(a.id)).collections.map((c) => c.path).sort()).toEqual(['Home', 'Work']);
    expect((await get(b.id)).collections).toEqual([]);
  });

  it('adds to a collection and takes bookmarks out of all collections', async () => {
    const { save, collection, bulk, get } = await setup();
    const work = await collection('Work');
    const home = await collection('Home');
    const a = await save('a', { collectionIds: [home.id] });
    await bulk([a.id], { type: 'addToCollection', collectionId: work.id });
    expect((await get(a.id)).collections.map((c) => c.path).sort()).toEqual(['Home', 'Work']);
    await bulk([a.id], { type: 'move', collectionId: null });
    expect((await get(a.id)).collections).toEqual([]);
  });

  it('rejects collections of other users', async () => {
    const { app, db, client, save } = await setup();
    const a = await save('a');
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    const foreign = collectionSummarySchema.parse(
      await (await bob.post('/api/collections', { name: 'Bob', parentId: null })).json(),
    );
    await expectApiError(
      await client.post('/api/bookmarks/bulk', {
        ids: [a.id],
        action: { type: 'move', collectionId: foreign.id },
      }),
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('bulk status', () => {
  it('moves to the catalog and the trash; undo restores the previous status', async () => {
    const { save, bulk, get, undo } = await setup();
    const a = await save('a');
    const b = await save('b', { status: 'catalog' });

    const catalog = await bulk([a.id, b.id], { type: 'setStatus', status: 'catalog' });
    expect(catalog.affected).toBe(1);
    expect((await get(a.id)).status).toBe('catalog');

    const trashed = await bulk([a.id, b.id], { type: 'trash' });
    expect(trashed.affected).toBe(2);
    expect((await get(b.id)).status).toBe('trashed');
    expect((await get(b.id)).trashedAt).not.toBeNull();

    await undo(trashed.operationId);
    expect((await get(a.id)).status).toBe('catalog');
    expect((await get(b.id)).status).toBe('catalog');
    expect((await get(b.id)).trashedAt).toBeNull();

    await undo(catalog.operationId);
    expect((await get(a.id)).status).toBe('active');
  });

  it('restores from the trash with setStatus', async () => {
    const { save, bulk, get } = await setup();
    const a = await save('a');
    await bulk([a.id], { type: 'trash' });
    await bulk([a.id], { type: 'setStatus', status: 'active' });
    const restored = await get(a.id);
    expect(restored.status).toBe('active');
    expect(restored.trashedAt).toBeNull();
  });

  it('deletes only trashed bookmarks for good, without an undo handle', async () => {
    const { client, save, bulk } = await setup();
    const a = await save('a');
    const b = await save('b');
    await bulk([a.id], { type: 'trash' });
    const result = await bulk([a.id, b.id], { type: 'deleteForever' });
    expect(result).toEqual({ affected: 1, operationId: null });
    expect((await client.get(`/api/bookmarks/${a.id}`)).status).toBe(404);
    expect((await client.get(`/api/bookmarks/${b.id}`)).status).toBe(200);
  });

  it('returns no undo handle when nothing changed', async () => {
    const { save, bulk } = await setup();
    const a = await save('a');
    expect(await bulk([a.id], { type: 'setStatus', status: 'active' })).toEqual({
      affected: 0,
      operationId: null,
    });
  });
});

describe('bulk read state', () => {
  it('sets the read state of the bookmarks that differ; undo restores each one', async () => {
    const { client, save, bulk, get, undo } = await setup();
    const a = await save('a');
    const b = await save('b');
    const c = await save('c');
    await client.patch(`/api/bookmarks/${b.id}`, { readState: 'reading' });
    await client.patch(`/api/bookmarks/${c.id}`, { readState: 'read' });
    const result = await bulk([a.id, b.id, c.id], { type: 'setReadState', readState: 'read' });
    expect(result.affected).toBe(2);
    expect((await get(a.id)).readState).toBe('read');
    expect((await get(b.id)).readState).toBe('read');
    expect((await undo(result.operationId)).restored).toBe(2);
    expect((await get(a.id)).readState).toBe('unread');
    expect((await get(b.id)).readState).toBe('reading');
    expect((await get(c.id)).readState).toBe('read');
  });
});

describe('bulk cockpit', () => {
  async function withGroup() {
    const ctx = await setup();
    const tab = (await (await ctx.client.post('/api/dashboard/tabs', { name: 'Work' })).json()) as {
      id: string;
    };
    const group = (await (
      await ctx.client.post('/api/dashboard/groups', { tabId: tab.id, name: 'Tools' })
    ).json()) as { id: string };
    const items = async () =>
      (
        (await (await ctx.client.get('/api/dashboard')).json()) as {
          tabs: { groups: { id: string; items: { bookmark: { id: string } }[] }[] }[];
        }
      ).tabs
        .flatMap((t) => t.groups)
        .find((g) => g.id === group.id)
        ?.items.map((item) => item.bookmark.id);
    return { ...ctx, groupId: group.id, items };
  }

  it('appends links to a group in order, skipping ones already in it, notes and the trash', async () => {
    const { client, save, bulk, undo, groupId, items } = await withGroup();
    const a = await save('a');
    const b = await save('b');
    const c = await save('c');
    const gone = await save('gone');
    await client.delete(`/api/bookmarks/${gone.id}`);
    const note = bookmarkSchema.parse(
      await (await client.post('/api/notes', { title: 'Memo', note: 'x' })).json(),
    );
    await client.post('/api/dashboard/items', { groupId, bookmarkId: b.id });

    const result = await bulk([c.id, a.id, b.id, note.id, gone.id], {
      type: 'addToGroup',
      groupId,
    });
    expect(result.affected).toBe(2);
    expect(await items()).toEqual([b.id, c.id, a.id]);

    expect((await undo(result.operationId)).restored).toBe(2);
    expect(await items()).toEqual([b.id]);
  });

  it('makes catalog bookmarks active, and undo puts them back into the catalog', async () => {
    const { client, save, bulk, get, undo, groupId, items } = await withGroup();
    const a = await save('a');
    await client.patch(`/api/bookmarks/${a.id}`, { status: 'catalog' });
    const result = await bulk([a.id], { type: 'addToGroup', groupId });
    expect((await get(a.id)).status).toBe('active');
    expect(await items()).toEqual([a.id]);
    expect((await undo(result.operationId)).restored).toBe(1);
    expect((await get(a.id)).status).toBe('catalog');
    expect(await items()).toEqual([]);
  });

  it('rejects groups of other users', async () => {
    const { app, db, save, groupId } = await withGroup();
    const a = await save('a');
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(
      await bob.post('/api/bookmarks/bulk', {
        ids: [a.id],
        action: { type: 'addToGroup', groupId },
      }),
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('undo', () => {
  it('works once and skips bookmarks deleted in the meantime', async () => {
    const { client, save, bulk, undo } = await setup();
    const a = await save('a');
    const b = await save('b');
    const trashed = await bulk([a.id, b.id], { type: 'trash' });
    await bulk([b.id], { type: 'deleteForever' });
    expect(await undo(trashed.operationId)).toEqual({ restored: 1 });
    await expectApiError(
      await client.post(`/api/bookmarks/bulk/${trashed.operationId ?? ''}/undo`),
      409,
      'CONFLICT',
    );
  });

  it('skips tags that were deleted in the meantime', async () => {
    const { db, save, bulk, get, undo } = await setup();
    const a = await save('a', { tags: ['keep', 'gone'] });
    const replaced = await bulk([a.id], { type: 'setTags', tags: [] });
    db.delete(tags).where(eq(tags.name, 'gone')).run();
    await undo(replaced.operationId);
    expect((await get(a.id)).tags).toEqual(['keep']);
  });

  it("ignores other users' bookmarks and operations", async () => {
    const { app, db, client, save, bulk, get } = await setup();
    const a = await save('a');
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });

    const res = await bob.post('/api/bookmarks/bulk', { ids: [a.id], action: { type: 'trash' } });
    expect(bulkResponseSchema.parse(await res.json())).toEqual({ affected: 0, operationId: null });
    expect((await get(a.id)).status).toBe('active');

    const mine = await bulk([a.id], { type: 'trash' });
    await expectApiError(
      await bob.post(`/api/bookmarks/bulk/${mine.operationId ?? ''}/undo`),
      404,
      'NOT_FOUND',
    );
    expect((await client.get(`/api/bookmarks/${a.id}`)).status).toBe(200);
  });

  it('expires after the retention window', async () => {
    const { db, save, bulk } = await setup();
    const a = await save('a');
    const { operationId } = await bulk([a.id], { type: 'trash' });
    const user = db.select({ userId: auditLog.userId }).from(auditLog).get();
    const later = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
    expect(() => undoBulkAction(db, user?.userId ?? '', operationId ?? '', later)).toThrow(
      'Operation not found',
    );
    expect(purgeExpiredAuditLog(db, later)).toBe(1);
    expect(db.select().from(auditLog).all()).toEqual([]);
  });
});
