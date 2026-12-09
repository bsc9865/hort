import http from 'node:http';
import { bookmarkSchema, snapshotListResponseSchema, archiveSummarySchema } from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { startFixtureServer, onlyLoopbackV4 } from '../test/http-fixture.js';
import { epubText, isEpub } from '../uploads/epub-text.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { findChromium } from './browser.js';
import { forbidsArchiving } from './capture.js';
import { extractReadable, inlineSnapshot, type Resource } from './inline.js';
import { SsrfProxy } from './proxy.js';
import { isExcluded } from './service.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const ARTICLE = `<!doctype html><html><head><title>Long read</title>
<link rel="stylesheet" href="/style.css"><script>window.evil = 1</script></head>
<body><header>Site nav</header><article><h1>Long read</h1>
${'<p>Archiving keeps every page you saved readable, even after the original disappears. '.repeat(12)}</p>
<img src="/pic.png" alt="Picture" onerror="alert(1)"><a href="javascript:alert(1)">bad</a></article></body></html>`;

describe('inlining', () => {
  const resources = new Map<string, Resource>([
    [
      'https://example.org/style.css',
      { mimeType: 'text/css', body: Buffer.from('body{background:url(bg.png)}') },
    ],
    ['https://example.org/bg.png', { mimeType: 'image/png', body: PNG }],
    ['https://example.org/pic.png', { mimeType: 'image/png', body: PNG }],
  ]);

  it('turns stylesheets and images into inline content', () => {
    const prepared = ARTICLE.replace('/style.css', 'https://example.org/style.css').replace(
      '/pic.png',
      'https://example.org/pic.png',
    );
    const html = inlineSnapshot(prepared, 'https://example.org/post', resources);
    expect(html).toContain('<style>body{background:url("data:image/png;base64,');
    expect(html).toContain('src="data:image/png;base64,');
    expect(html).toContain('<base target="_blank">');
    expect(html).not.toContain('rel="stylesheet"');
  });

  it('extracts the article as a reader view without scripts', () => {
    const article = extractReadable(ARTICLE, 'https://example.org/post', resources, 'en');
    expect(article?.title).toBe('Long read');
    expect(article?.text).toContain('Archiving keeps every page');
    expect(article?.text).not.toContain('Site nav');
    expect(article?.html).not.toContain('window.evil');
    expect(article?.html).not.toContain('onerror');
    expect(article?.html).toContain('src="data:image/png;base64,');
  });

  it('knows pages that forbid archiving and excluded domains', () => {
    expect(forbidsArchiving('noindex, noarchive', '')).toBe(true);
    expect(forbidsArchiving(undefined, 'none')).toBe(true);
    expect(forbidsArchiving(undefined, 'index, follow')).toBe(false);
    expect(isExcluded('https://www.bank.example/login', ['bank.example'])).toBe(true);
    expect(isExcluded('https://my.bank.example/', ['bank.example'])).toBe(true);
    expect(isExcluded('https://notbank.example/', ['bank.example'])).toBe(false);
  });
});

let fixture: Awaited<ReturnType<typeof startFixtureServer>>;

beforeAll(async () => {
  fixture = await startFixtureServer({
    '/article': (_req, res) =>
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(ARTICLE),
    '/style.css': (_req, res) =>
      res.writeHead(200, { 'content-type': 'text/css' }).end('body { color: rgb(1, 2, 3); }'),
    '/pic.png': (_req, res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG),
    '/private': (_req, res) =>
      res
        .writeHead(200, { 'content-type': 'text/html', 'x-robots-tag': 'noarchive' })
        .end('<p>secret</p>'),
    '/gone': (_req, res) => res.writeHead(404).end('gone'),
    // localhost also resolves to ::1, which the test policy blocks.
    '/to-private': (_req, res) =>
      res.writeHead(302, { location: `http://localhost:${String(fixture.port)}/article` }).end(),
  });
});
afterAll(async () => {
  await fixture.close();
});

describe('SSRF proxy', () => {
  it('forwards allowed requests and refuses blocked addresses', async () => {
    const proxy = new SsrfProxy(onlyLoopbackV4);
    const port = await proxy.start();
    const get = (target: string) =>
      new Promise<number>((resolve, reject) => {
        http
          .get(
            { host: '127.0.0.1', port, path: target, headers: { host: new URL(target).host } },
            (res) => {
              res.resume();
              resolve(res.statusCode ?? 0);
            },
          )
          .on('error', reject);
      });
    expect(await get(`${fixture.origin}/style.css`)).toBe(200);
    expect(await get('http://10.0.0.1/')).toBe(403);
    expect(proxy.takeBlocked()).toEqual(new Set(['10.0.0.1']));
    await proxy.stop();
  });
});

const chromium = findChromium(undefined);

describe.skipIf(!chromium)('archiving with a browser', () => {
  async function setup() {
    const ctx = createTestApp({}, { chromiumPath: chromium });
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const save = async (path: string) =>
      bookmarkSchema.parse(
        await (await client.post('/api/bookmarks', { url: `${fixture.origin}${path}` })).json(),
      );
    const drain = async () => {
      while ((await ctx.services.worker.runDue()) > 0) {
        // until the queue is empty
      }
    };
    const snapshots = async (id: string) =>
      snapshotListResponseSchema.parse(
        await (await client.get(`/api/bookmarks/${id}/snapshots`)).json(),
      );
    return { ...ctx, client, save, drain, snapshots };
  }

  it('archives a new bookmark: HTML, reader view and screenshot', { timeout: 60_000 }, async () => {
    const { client, save, drain, snapshots, services } = await setup();
    const bookmark = await save('/article');
    expect(bookmark.archive?.state).toBe('pending');
    await drain();
    const result = await snapshots(bookmark.id);
    expect(result.archive?.state).toBe('done');
    expect(result.title).toBe('Long read');
    expect(result.items.map((item) => item.kind)).toEqual(['html', 'readable', 'screenshot']);

    const html = result.items.find((item) => item.kind === 'html');
    const res = await client.get(html?.url ?? '');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    const body = await res.text();
    expect(body).toContain('rgb(1, 2, 3)');
    expect(body).toContain('data:image/png;base64,');
    expect(body).not.toContain('window.evil');

    // The screenshot became the preview image.
    const after = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(after.archive).toMatchObject({ state: 'done', reason: null });
    expect(after.previewImageUrl).not.toBeNull();

    const summary = archiveSummarySchema.parse(
      await (await client.get('/api/archive/summary')).json(),
    );
    expect(summary).toMatchObject({ available: true, counts: { done: 1 } });
    expect(summary.bytes).toBeGreaterThan(0);
    await services.archive.browser?.close();
  });

  it(
    'archives a page as the browser showed it, for pages behind a login',
    { timeout: 60_000 },
    async () => {
      const { client, save, drain, snapshots, services } = await setup();
      // The server would only get the login page; the browser sends what the person saw.
      const bookmark = await save('/article?behind-login=1');
      await drain();
      const res = await client.post(`/api/bookmarks/${bookmark.id}/archive/page`, {
        html: '<!doctype html><html><head><title>Members only</title></head><body><article><h1>Members only</h1><p>Secret quokka research that only signed-in members can read, with enough words to make a proper article for the reader view to keep.</p></article></body></html>',
      });
      expect(res.status).toBe(202);
      await drain();
      const result = await snapshots(bookmark.id);
      expect(result.archive?.state).toBe('done');
      const html = result.items.find((item) => item.kind === 'html');
      expect(await (await client.get(html?.url ?? '')).text()).toContain('Secret quokka research');
      const found = (await (await client.get('/api/bookmarks?q=quokka')).json()) as {
        items: { id: string }[];
      };
      expect(found.items.map((b) => b.id)).toEqual([bookmark.id]);
      await services.archive.browser?.close();
    },
  );

  it(
    'exports reader views as e-books, one article or a whole collection',
    { timeout: 60_000 },
    async () => {
      const { client, save, drain, services } = await setup();
      const bookmark = await save('/article');
      await drain();
      const one = await client.get(`/api/bookmarks/${bookmark.id}/epub`);
      expect(one.status).toBe(200);
      expect(one.headers.get('content-type')).toBe('application/epub+zip');
      const book = Buffer.from(await one.arrayBuffer());
      expect(isEpub(book)).toBe(true);
      expect(epubText(book)).toContain('Long read');

      const collection = (await (
        await client.post('/api/collections', { name: 'Reading' })
      ).json()) as {
        id: string;
      };
      await client.patch(`/api/bookmarks/${bookmark.id}`, { collectionIds: [collection.id] });
      const all = await client.get(`/api/collections/${collection.id}/epub`);
      expect(all.status).toBe(200);
      expect(all.headers.get('content-disposition')).toContain('Reading.epub');
      const empty = (await (await client.post('/api/collections', { name: 'Empty' })).json()) as {
        id: string;
      };
      expect((await client.get(`/api/collections/${empty.id}/epub`)).status).toBe(404);
      await services.archive.browser?.close();
    },
  );

  it('skips noarchive pages and records failures', { timeout: 60_000 }, async () => {
    const { save, drain, snapshots, services } = await setup();
    const secret = await save('/private');
    const gone = await save('/gone');
    const redirected = await save('/to-private');
    await drain();
    expect((await snapshots(redirected.id)).archive).toMatchObject({
      state: 'skipped',
      reason: 'blocked',
    });
    expect((await snapshots(secret.id)).archive).toMatchObject({
      state: 'skipped',
      reason: 'noarchive',
    });
    expect((await snapshots(gone.id)).archive).toMatchObject({
      state: 'failed',
      reason: 'http_error',
      httpStatus: 404,
    });
    expect((await snapshots(secret.id)).items).toEqual([]);
    await services.archive.browser?.close();
  });

  it(
    'respects the user settings and protects snapshots of other users',
    { timeout: 60_000 },
    async () => {
      const { app, db, client, save, drain, snapshots, services } = await setup();
      await client.patch('/api/settings', { archiveOnSave: false });
      const manual = await save('/article');
      expect(manual.archive).toBeNull();
      expect((await client.post(`/api/bookmarks/${manual.id}/archive`)).status).toBe(202);
      await drain();
      const result = await snapshots(manual.id);
      expect(result.archive?.state).toBe('done');

      setRegistrationOpen(db, true);
      const bob = createClient(app);
      await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
      await expectApiError(await bob.get(result.items[0]?.url ?? ''), 404, 'NOT_FOUND');
      await expectApiError(
        await bob.get(`/api/bookmarks/${manual.id}/snapshots`),
        404,
        'NOT_FOUND',
      );

      await client.patch('/api/settings', { archiveExcludedDomains: ['127.0.0.1'] });
      expect((await client.post('/api/archive/run')).status).toBe(202);
      await client.post(`/api/bookmarks/${manual.id}/archive`);
      await drain();
      expect((await snapshots(manual.id)).archive).toMatchObject({
        state: 'skipped',
        reason: 'excluded',
      });
      await services.archive.browser?.close();
    },
  );
});

describe('archive without a browser', () => {
  it('reports unavailable and refuses to queue', async () => {
    const ctx = createTestApp();
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const bookmark = bookmarkSchema.parse(
      await (await client.post('/api/bookmarks', { url: `${fixture.origin}/article` })).json(),
    );
    expect(bookmark.archive).toBeNull();
    const summary = archiveSummarySchema.parse(
      await (await client.get('/api/archive/summary')).json(),
    );
    expect(summary).toMatchObject({ available: false, counts: { none: 1 } });
    await expectApiError(await client.post('/api/archive/run'), 409, 'CONFLICT');
  });
});
