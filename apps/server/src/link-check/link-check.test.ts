import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  linkCheckSummarySchema,
  runLinkChecksResponseSchema,
} from '@hort/shared';
import { linkChecks } from '@hort/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { startFixtureServer, onlyLoopbackV4 } from '../test/http-fixture.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { createLinkChecker } from './checker.js';
import { classify, nextCheckAt, type CheckOutcome } from './classify.js';
import { dueBookmarks, runDueChecks } from './service.js';

let fixture: Awaited<ReturnType<typeof startFixtureServer>>;
const methods: string[] = [];

beforeAll(async () => {
  fixture = await startFixtureServer({
    '/ok': (req, res) => {
      methods.push(`${req.method ?? ''} /ok`);
      res.writeHead(200, { 'content-type': 'text/html' }).end('<p>ok</p>');
    },
    '/gone': (_req, res) => res.writeHead(410).end(),
    '/moved': (_req, res) => res.writeHead(301, { location: '/ok' }).end(),
    '/no-head': (req, res) => res.writeHead(req.method === 'HEAD' ? 405 : 200).end(),
    '/error': (_req, res) => res.writeHead(503).end(),
    '/login': (_req, res) => res.writeHead(401).end(),
  });
});
afterAll(async () => {
  await fixture.close();
});

const url = (path: string) => `${fixture.origin}${path}`;

describe('classify', () => {
  const page = 'https://example.org/page';
  const run = (outcome: CheckOutcome, failures = 0) => classify(outcome, page, failures);

  it('treats an answer at the same (normalized) address as ok, others as a redirect', () => {
    expect(
      run({ kind: 'response', status: 200, finalUrl: 'http://www.example.org/page/' }).state,
    ).toBe('ok');
    expect(run({ kind: 'response', status: 200, finalUrl: 'https://example.org/new' })).toEqual({
      state: 'redirect',
      httpStatus: 200,
      finalUrl: 'https://example.org/new',
      failures: 0,
    });
  });

  it('does not report an entry page moving within its own site', () => {
    const home = (finalUrl: string) =>
      classify({ kind: 'response', status: 200, finalUrl }, 'https://deepl.com/', 0).state;
    expect(home('https://www.deepl.com/en/translator')).toBe('ok');
    expect(home('https://example.org/')).toBe('redirect');
    // A deep link sent to the home page is how many sites answer a removed page: keep it.
    expect(
      classify(
        { kind: 'response', status: 200, finalUrl: 'https://deepl.com/' },
        'https://deepl.com/old?id=1',
        0,
      ).state,
    ).toBe('redirect');
  });

  it('marks gone pages and unknown hosts broken at once', () => {
    expect(run({ kind: 'http_error', status: 404 }).state).toBe('broken');
    expect(run({ kind: 'http_error', status: 410 }).state).toBe('broken');
    expect(run({ kind: 'error', reason: 'dns' }).state).toBe('broken');
  });

  it('needs two transient failures in a row before a link counts as broken', () => {
    expect(run({ kind: 'http_error', status: 503 })).toMatchObject({
      state: 'failing',
      failures: 1,
    });
    expect(run({ kind: 'error', reason: 'timeout' }, 1)).toMatchObject({
      state: 'broken',
      failures: 2,
    });
    expect(run({ kind: 'http_error', status: 429 }).state).toBe('failing');
  });

  it('counts other client errors (login required) as existing pages', () => {
    expect(run({ kind: 'http_error', status: 401 }).state).toBe('ok');
    expect(run({ kind: 'http_error', status: 403 }).state).toBe('ok');
    expect(run({ kind: 'error', reason: 'blocked' }).state).toBe('blocked');
  });

  it('schedules the next check by state, with jitter for healthy links', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const days = (date: Date) => (date.getTime() - now.getTime()) / 86_400_000;
    expect(days(nextCheckAt('ok', now, () => 0.5))).toBe(30);
    expect(days(nextCheckAt('ok', now, () => 0))).toBe(27);
    expect(days(nextCheckAt('redirect', now, () => 1))).toBe(33);
    expect(days(nextCheckAt('broken', now))).toBe(7);
    expect(days(nextCheckAt('failing', now))).toBe(1);
  });
});

describe('checker', () => {
  const checker = createLinkChecker({ isAllowedAddress: onlyLoopbackV4, timeoutMs: 2000 });

  it('uses HEAD and falls back to GET when HEAD is refused', async () => {
    methods.length = 0;
    expect(await checker.check(url('/ok'))).toEqual({
      kind: 'response',
      status: 200,
      finalUrl: url('/ok'),
    });
    expect(methods).toEqual(['HEAD /ok']);
    expect(await checker.check(url('/no-head'))).toMatchObject({ kind: 'response', status: 200 });
  });

  it('follows redirects and reports errors', async () => {
    expect(await checker.check(url('/moved'))).toMatchObject({ finalUrl: url('/ok') });
    expect(await checker.check(url('/gone'))).toEqual({ kind: 'http_error', status: 410 });
    expect(await checker.check('http://10.0.0.1/')).toEqual({ kind: 'error', reason: 'blocked' });
  });

  // Real DNS: a negative answer can take seconds on CI runners, so this check gets more time.
  it('reports unknown hosts', { timeout: 20_000 }, async () => {
    const patient = createLinkChecker({ isAllowedAddress: onlyLoopbackV4, timeoutMs: 15_000 });
    expect(await patient.check('http://hort-link-check.invalid/')).toEqual({
      kind: 'error',
      reason: 'dns',
    });
  });
});

async function setup(env: Record<string, string> = {}) {
  const ctx = createTestApp(env);
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const save = async (path: string) =>
    bookmarkSchema.parse(
      await (await client.post('/api/bookmarks', { url: url(path), title: path })).json(),
    );
  const summary = async () =>
    linkCheckSummarySchema.parse(await (await client.get('/api/link-checks/summary')).json());
  return { ...ctx, client, save, summary };
}

describe('link check API', () => {
  it('checks one bookmark on request', async () => {
    const { client, save } = await setup();
    const gone = await save('/gone');
    expect(gone.linkCheck).toBeNull();
    const res = await client.post(`/api/bookmarks/${gone.id}/check`);
    expect(res.status).toBe(200);
    const checked = bookmarkSchema.parse(await res.json());
    expect(checked.linkCheck).toMatchObject({ state: 'broken', httpStatus: 410, finalUrl: null });
  });

  it('checks all due links in the background and lists broken and redirected ones', async () => {
    const { client, save, summary, services } = await setup();
    await save('/ok');
    await save('/gone');
    await save('/moved');
    await save('/error');
    expect((await summary()).counts.unchecked).toBe(4);

    const run = await client.post('/api/link-checks/run');
    expect(run.status).toBe(202);
    expect(runLinkChecksResponseSchema.parse(await run.json())).toEqual({ scheduled: 4 });
    // Metadata jobs of the new bookmarks run first (higher priority).
    while ((await services.worker.runDue()) > 0) {
      // keep draining the queue
    }

    const after = await summary();
    expect(after).toMatchObject({
      available: true,
      enabled: true,
      counts: { ok: 1, broken: 1, redirect: 1, failing: 1, blocked: 0, unchecked: 0 },
    });
    expect(after.lastCheckedAt).not.toBeNull();

    const search = async (q: string) =>
      bookmarkListResponseSchema
        .parse(await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json())
        .items.map((item) => item.title);
    expect(await search('is:broken')).toEqual(['/gone']);
    expect(await search('is:redirect')).toEqual(['/moved']);
  });

  it('starts over when the address changes', async () => {
    const { client, save } = await setup();
    const bookmark = await save('/gone');
    await client.post(`/api/bookmarks/${bookmark.id}/check`);
    const updated = bookmarkSchema.parse(
      await (await client.patch(`/api/bookmarks/${bookmark.id}`, { url: url('/ok') })).json(),
    );
    expect(updated.linkCheck).toBeNull();
  });

  it('respects the user setting and the instance switch', async () => {
    const { client, db, save, summary } = await setup();
    await save('/ok');
    await client.patch('/api/settings', { linkCheckEnabled: false });
    expect(dueBookmarks(db, new Date(), 10)).toEqual([]);
    expect((await summary()).enabled).toBe(false);
    await expectApiError(await client.post('/api/link-checks/run'), 409, 'LINK_CHECK_DISABLED');

    const off = await setup({ LINK_CHECK: 'false' });
    const bookmark = await off.save('/ok');
    expect((await off.summary()).available).toBe(false);
    await expectApiError(
      await off.client.post(`/api/bookmarks/${bookmark.id}/check`),
      409,
      'LINK_CHECK_DISABLED',
    );
  });

  it("never checks or reveals other users' bookmarks", async () => {
    const { app, db, client, save } = await setup();
    const mine = await save('/ok');
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await bob.post(`/api/bookmarks/${mine.id}/check`), 404, 'NOT_FOUND');
    await bob.post('/api/link-checks/run');
    expect(db.select().from(linkChecks).all()).toEqual([]);
    expect((await client.get('/api/link-checks/summary')).status).toBe(200);
  });

  it('stops when the time budget is used up and continues on the next run', async () => {
    const { db, save, services } = await setup();
    await save('/ok');
    await save('/gone');
    expect(
      await runDueChecks({ db, checker: services.linkChecker, budgetMs: 0, spacingMs: 0 }),
    ).toBe(0);
    expect(
      await runDueChecks({ db, checker: services.linkChecker, budgetMs: 60_000, spacingMs: 0 }),
    ).toBe(2);
    expect(dueBookmarks(db, new Date(), 10)).toEqual([]);
  });
});
