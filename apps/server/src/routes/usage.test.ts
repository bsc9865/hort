import { bookmarks, eq, instanceSettings, users } from '@hort/db';
import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  dashboardTabSchema,
  rediscoverSchema,
  usageSuggestionsSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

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
  const suggestions = async () =>
    usageSuggestionsSchema.parse(await (await client.get('/api/suggestions/usage')).json());
  /** Makes a bookmark look a year old and untouched, as if counting ran for a year. */
  const age = (id: string) => {
    const past = new Date(Date.now() - YEAR_MS);
    ctx.db
      .update(bookmarks)
      .set({ createdAt: past, updatedAt: past })
      .where(eq(bookmarks.id, id))
      .run();
  };
  const trackingSince = (ms: number) =>
    ctx.db
      .update(instanceSettings)
      .set({ value: String(ms) })
      .where(eq(instanceSettings.key, 'usageTrackingSince'))
      .run();
  // Rediscovery waits until an account is two weeks old (fresh imports are not "old finds").
  const settle = () =>
    ctx.db
      .update(users)
      .set({ createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) })
      .run();
  return { ...ctx, client, save, suggestions, age, trackingSince, settle };
}

describe('usage suggestions', () => {
  it('suggests often used links for the cockpit and long unused ones for the catalog', async () => {
    const { client, save, suggestions, age, trackingSince } = await setup();
    const used = await save('used');
    const unused = await save('unused');
    const pinned = await save('pinned');
    const placed = await save('placed');
    for (let i = 0; i < 5; i += 1) await client.post(`/api/bookmarks/${used.id}/opened`);
    await client.patch(`/api/bookmarks/${pinned.id}`, { pinned: true });
    const tab = dashboardTabSchema.parse(
      await (await client.post('/api/dashboard/tabs', { name: 'Start' })).json(),
    );
    const group = (await (
      await client.post('/api/dashboard/groups', { tabId: tab.id, name: 'Tools' })
    ).json()) as { id: string };
    await client.post('/api/dashboard/items', { groupId: group.id, bookmarkId: placed.id });
    for (const b of [unused, pinned, placed]) age(b.id);

    // Counting only just started: nothing counts as unused yet.
    let result = await suggestions();
    expect(result.cockpit.map((b) => b.title)).toEqual(['used']);
    expect(result.catalog).toEqual([]);

    trackingSince(Date.now() - YEAR_MS);
    result = await suggestions();
    expect(result).toMatchObject({ catalogTotal: 1, catalogMonths: 6 });
    expect(result.catalog.map((b) => b.title)).toEqual(['unused']);

    // Dismissed: not again. Opening (or a shorter period) changes the picture.
    await client.post('/api/suggestions/usage/dismiss', { bookmarkId: used.id, kind: 'cockpit' });
    expect((await suggestions()).cockpit).toEqual([]);
    await client.patch('/api/settings', { catalogSuggestMonths: 0 });
    expect(await suggestions()).toMatchObject({ catalog: [], catalogTotal: 0, catalogMonths: 0 });
    await client.patch('/api/settings', { catalogSuggestMonths: 6 });
    await client.post(`/api/bookmarks/${unused.id}/opened`);
    expect((await suggestions()).catalog).toEqual([]);
  });

  it('dismisses only own bookmarks', async () => {
    const { app, db, save } = await setup();
    const own = await save('own');
    setRegistrationOpen(db, true);
    const other = createClient(app);
    await other.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(
      await other.post('/api/suggestions/usage/dismiss', { bookmarkId: own.id, kind: 'catalog' }),
      404,
      'NOT_FOUND',
    );
    expect((await other.get('/api/suggestions/usage')).status).toBe(200);
  });
});

describe('reminders and rediscovery', () => {
  it('sets reminders, lists due and upcoming ones, and finds them by search', async () => {
    const { client, save, settle } = await setup();
    settle();
    const hour = 60 * 60 * 1000;
    const due = await save('due', { remindAt: new Date(Date.now() - hour).toISOString() });
    expect(due.remindAt).not.toBeNull();
    const soon = await save('soon');
    const patched = bookmarkSchema.parse(
      await (
        await client.patch(`/api/bookmarks/${soon.id}`, {
          remindAt: new Date(Date.now() + 48 * hour).toISOString(),
        })
      ).json(),
    );
    expect(patched.remindAt).not.toBeNull();
    await save('later', { remindAt: new Date(Date.now() + 30 * 24 * hour).toISOString() });
    await save('none');

    const result = rediscoverSchema.parse(await (await client.get('/api/rediscover')).json());
    expect(result.due.map((b) => b.title)).toEqual(['due']);
    expect(result.upcoming.map((b) => b.title)).toEqual(['soon']);
    expect(result.random).toHaveLength(3);
    expect(result.week).toEqual({ saved: 4, opened: 0 });

    const titles = async (q: string) =>
      bookmarkListResponseSchema
        .parse(await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json())
        .items.map((b) => b.title)
        .sort();
    expect(await titles('is:due')).toEqual(['due']);
    expect(await titles('is:reminder')).toEqual(['due', 'later', 'soon']);

    // Done: the reminder is removed.
    await client.patch(`/api/bookmarks/${due.id}`, { remindAt: null });
    expect(await titles('is:due')).toEqual([]);
    await expectApiError(
      await client.patch(`/api/bookmarks/${due.id}`, { remindAt: 'tomorrow' }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('shows bookmarks saved on this day in earlier years, in the local time zone', async () => {
    const { client, save, db, settle } = await setup();
    settle();
    const old = await save('twoyearsago');
    await save('today');
    // 23:30 UTC on this date two years ago: at UTC+1 that is already the next day.
    const now = new Date();
    const past = new Date(
      Date.UTC(now.getUTCFullYear() - 2, now.getUTCMonth(), now.getUTCDate(), 23, 30),
    );
    db.update(bookmarks).set({ createdAt: past }).where(eq(bookmarks.id, old.id)).run();
    const list = async (offset: number) =>
      rediscoverSchema
        .parse(await (await client.get(`/api/rediscover?utcOffset=${String(offset)}`)).json())
        .onThisDay.map((b) => b.title);
    const sameLocalDay = (offset: number) => {
      const day = (ms: number) => new Date(ms + offset * 60_000).toISOString().slice(5, 10);
      return day(past.getTime()) === day(Date.now());
    };
    for (const offset of [0, 60]) {
      expect(await list(offset)).toEqual(sameLocalDay(offset) ? ['twoyearsago'] : []);
    }
    expect((await client.get('/api/rediscover?utcOffset=900')).status).toBe(400);
    // The random pick stays the same during a day.
    const picks = async () =>
      rediscoverSchema
        .parse(await (await client.get('/api/rediscover')).json())
        .random.map((bookmark) => bookmark.id);
    expect(await picks()).toEqual(await picks());
  });
});
