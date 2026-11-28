import { bookmarks, eq, rules } from '@hort/db';
import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  collectionSummarySchema,
  ruleListSchema,
  ruleRunResponseSchema,
  ruleSchema,
} from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enqueueDueRules } from '../rules/job.js';
import { createClient, createTestApp, expectApiError, ORIGIN } from '../test/harness.js';
import { startFixtureServer } from '../test/http-fixture.js';

let site: Awaited<ReturnType<typeof startFixtureServer>>;

beforeAll(async () => {
  const page = (title: string) => (_req: unknown, res: import('node:http').ServerResponse) => {
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>${title}</title>`);
  };
  site = await startFixtureServer({ '/rust': page('Rust tips'), '/go': page('Go tips') });
});
afterAll(async () => {
  await site.close();
});

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const createRule = async (body: Record<string, unknown>) => {
    const res = await client.post('/api/rules', body);
    expect(res.status).toBe(201);
    return ruleSchema.parse(await res.json());
  };
  const save = async (body: Record<string, unknown>) =>
    bookmarkSchema.parse(await (await client.post('/api/bookmarks', body)).json());
  const get = async (id: string) =>
    bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json());
  const run = async (id: string) =>
    ruleRunResponseSchema.parse(await (await client.post(`/api/rules/${id}/run`)).json());
  const collection = async (body: Record<string, unknown>) =>
    collectionSummarySchema.parse(await (await client.post('/api/collections', body)).json());
  /** Runs background jobs until none are left (also those queued by finished jobs). */
  const drain = async () => {
    while ((await ctx.services.worker.runDue()) > 0);
  };
  return { ...ctx, client, createRule, save, get, run, collection, drain };
}

describe('rules', () => {
  it('creates, lists, changes and deletes rules, checking their targets', async () => {
    const { client, createRule, collection } = await setup();
    const rule = await createRule({
      name: 'GitHub',
      query: 'site:github.com',
      actions: [{ type: 'addTags', tags: ['code'] }],
    });
    expect(rule).toMatchObject({
      onSave: true,
      onSchedule: false,
      enabled: true,
      lastRunAt: null,
      lastAffected: 0,
    });
    const changed = ruleSchema.parse(
      await (await client.patch(`/api/rules/${rule.id}`, { enabled: false, name: 'GH' })).json(),
    );
    expect(changed).toMatchObject({ enabled: false, name: 'GH' });
    expect(
      ruleListSchema.parse(await (await client.get('/api/rules')).json()).items.map((r) => r.id),
    ).toEqual([rule.id]);

    const smart = await collection({ name: 'Smart', smartQuery: 'is:unread' });
    for (const action of [
      { type: 'addToCollection', collectionId: 'nope' },
      { type: 'moveToCollection', collectionId: smart.id },
      { type: 'addToGroup', groupId: 'nope' },
    ]) {
      await expectApiError(
        await client.post('/api/rules', { name: 'x', query: 'x', actions: [action] }),
        400,
        'VALIDATION_FAILED',
      );
    }
    await expectApiError(
      await client.post('/api/rules', { name: 'x', query: 'x', actions: [] }),
      400,
      'VALIDATION_FAILED',
    );
    expect((await client.delete(`/api/rules/${rule.id}`)).status).toBe(204);
    await expectApiError(await client.delete(`/api/rules/${rule.id}`), 404, 'NOT_FOUND');
  });

  it('runs on save once the title is loaded, but not for imports or disabled rules', async () => {
    const { createRule, save, get, drain, client, app } = await setup();
    await createRule({
      name: 'Rust',
      query: 'rust',
      actions: [{ type: 'addTags', tags: ['lang'] }, { type: 'pin' }],
    });
    await createRule({
      name: 'Off',
      query: 'rust',
      enabled: false,
      actions: [{ type: 'markRead' }],
    });
    const rust = await save({ url: `${site.origin}/rust` });
    const go = await save({ url: `${site.origin}/go` });
    expect((await get(rust.id)).tags).toEqual([]);
    await drain(); // metadata, then the rules
    expect(await get(rust.id)).toMatchObject({
      title: 'Rust tips',
      tags: ['lang'],
      pinned: true,
      readState: 'unread',
    });
    expect(await get(go.id)).toMatchObject({ tags: [], pinned: false });

    // Imported bookmarks are left alone.
    const form = new FormData();
    const html = `<DL><DT><A HREF="${site.origin}/rust?imported">Rust imported</A></DL>`;
    form.set('file', new File([html], 'bookmarks.html', { type: 'text/html' }));
    await app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: {
        cookie: [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        origin: ORIGIN,
      },
      body: form,
    });
    await drain();
    const imported = bookmarkListResponseSchema
      .parse(await (await client.get('/api/bookmarks?q=imported')).json())
      .items.at(0);
    expect(imported).toMatchObject({ tags: [], pinned: false });
  });

  it('runs now over the library, changing only what is needed, and the run can be undone', async () => {
    const { createRule, save, get, run, client, collection, db } = await setup();
    const target = await collection({ name: 'Code' });
    const other = await collection({ name: 'Other' });
    const tab = (await (await client.post('/api/dashboard/tabs', { name: 'Tab' })).json()) as {
      id: string;
    };
    const group = (await (
      await client.post('/api/dashboard/groups', { tabId: tab.id, name: 'Group' })
    ).json()) as { id: string };
    const a = await save({
      url: 'https://github.com/a',
      title: 'A',
      tags: ['old', 'Code'],
      collectionIds: [other.id],
    });
    const b = await save({ url: 'https://gist.github.com/b', title: 'B' });
    await save({ url: 'https://example.org/c', title: 'C' });
    const rule = await createRule({
      name: 'GitHub',
      query: 'site:github.com',
      enabled: false, // "run now" works for disabled rules too
      actions: [
        { type: 'addTags', tags: ['code'] },
        { type: 'removeTags', tags: ['old'] },
        { type: 'moveToCollection', collectionId: target.id },
        { type: 'addToGroup', groupId: group.id },
        { type: 'markRead' },
        { type: 'pin' },
        { type: 'moveToCatalog' },
      ],
    });

    const first = await run(rule.id);
    expect(first.affected).toBe(2);
    expect(first.operationId).not.toBeNull();
    for (const id of [a.id, b.id]) {
      // The existing tag "Code" is reused (tags match case-insensitively).
      expect(await get(id)).toMatchObject({
        tags: ['Code'],
        collections: [{ id: target.id, path: 'Code' }],
        readState: 'read',
        pinned: true,
        status: 'catalog',
      });
    }
    // Nothing left to do: a second run changes nothing and leaves no undo entry.
    expect(await run(rule.id)).toEqual({ affected: 0, operationId: null });
    const listed = ruleListSchema.parse(await (await client.get('/api/rules')).json()).items[0];
    expect(listed).toMatchObject({ lastAffected: 0 });
    expect(listed?.lastRunAt).not.toBeNull();

    // Undo restores everything, including the cockpit links.
    const undo = await client.post(`/api/bookmarks/bulk/${first.operationId ?? ''}/undo`);
    expect(undo.status).toBe(200);
    expect(await get(a.id)).toMatchObject({
      tags: ['Code', 'old'],
      collections: [{ id: other.id, path: 'Other' }],
      readState: 'unread',
      pinned: false,
      status: 'active',
    });
    const dashboard = (await (await client.get('/api/dashboard')).json()) as {
      tabs: { groups: { items: unknown[] }[] }[];
    };
    expect(dashboard.tabs[0]?.groups[0]?.items).toEqual([]);
    expect(db.select().from(bookmarks).where(eq(bookmarks.id, b.id)).get()?.pinned).toBe(false);
  });

  it('runs scheduled rules once a day, starting a day after they are switched on', async () => {
    const { createRule, save, get, db, drain } = await setup();
    const old = await save({ url: 'https://example.org/old', title: 'Old' });
    const fresh = await save({ url: 'https://example.org/fresh', title: 'Fresh' });
    const day = 24 * 60 * 60 * 1000;
    db.update(bookmarks)
      .set({ createdAt: new Date(Date.now() - 40 * day) })
      .where(eq(bookmarks.id, old.id))
      .run();
    const rule = await createRule({
      name: 'Old unread to catalog',
      query: 'is:unread before:30d',
      onSave: false,
      onSchedule: true,
      actions: [{ type: 'moveToCatalog' }],
    });
    expect(enqueueDueRules(db)).toBe(false);
    db.update(rules)
      .set({ lastScheduledAt: new Date(Date.now() - 2 * day) })
      .where(eq(rules.id, rule.id))
      .run();
    expect(enqueueDueRules(db)).toBe(true);
    await drain();
    expect((await get(old.id)).status).toBe('catalog');
    expect((await get(fresh.id)).status).toBe('active');
    expect(enqueueDueRules(db)).toBe(false);
  });

  it('searches by address pattern, source and relative date', async () => {
    const { save, client, db } = await setup();
    const issue = await save({ url: 'https://github.com/hort/hort/issues/1', title: 'Issue' });
    await save({ url: 'https://github.com/hort/hort/pull/2', title: 'Pull', source: 'extension' });
    const titles = async (q: string) =>
      bookmarkListResponseSchema
        .parse(await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json())
        .items.map((b) => b.title)
        .sort();
    expect(await titles('url:github.com/*/issues')).toEqual(['Issue']);
    expect(await titles('-url:ISSUES')).toEqual(['Pull']);
    expect(await titles('source:extension')).toEqual(['Pull']);
    db.update(bookmarks)
      .set({ createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) })
      .where(eq(bookmarks.id, issue.id))
      .run();
    expect(await titles('before:1w')).toEqual(['Issue']);
    expect(await titles('after:1w')).toEqual(['Pull']);
  });
});
