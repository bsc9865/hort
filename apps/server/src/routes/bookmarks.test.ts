import { bookmarks, eq, jobs } from '@hort/db';
import { FETCH_METADATA, enqueuePendingMetadataJobs } from '../bookmarks/fetch-metadata-job.js';
import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  linkPreviewResponseSchema,
  type Bookmark,
} from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { startFixtureServer } from '../test/http-fixture.js';
import { PNG_1X1, SVG } from '../test/images.js';

let site: Awaited<ReturnType<typeof startFixtureServer>>;

beforeAll(async () => {
  site = await startFixtureServer({
    '/article': (_req, res) =>
      res.writeHead(200, { 'content-type': 'text/html' }).end(`<head>
        <title>The Article</title>
        <meta name="description" content="Worth reading">
        <meta property="og:image" content="/cover.png">
        <link rel="icon" href="/icon.svg" type="image/svg+xml">
      </head>`),
    '/other': (_req, res) =>
      res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Other</title>'),
    '/gone': (_req, res) => res.writeHead(410).end(),
    '/cover.png': (_req, res) => res.writeHead(200).end(PNG_1X1),
    '/icon.svg': (_req, res) => res.writeHead(200).end(SVG),
  });
});
afterAll(async () => {
  await site.close();
});

const ada = { email: 'ada@example.org', password: 'correct horse' };
const bob = { email: 'bob@example.org', password: 'battery staple' };

async function signedIn() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', ada);
  return { ...ctx, client };
}

async function create(
  client: ReturnType<typeof createClient>,
  body: Record<string, unknown>,
): Promise<Bookmark> {
  const res = await client.post('/api/bookmarks', body);
  expect(res.status).toBe(201);
  return bookmarkSchema.parse(await res.json());
}

describe('authorization', () => {
  it('requires a session for every bookmark endpoint', async () => {
    const { app } = createTestApp();
    const client = createClient(app);
    for (const res of [
      await client.get('/api/bookmarks'),
      await client.post('/api/bookmarks', { url: 'https://example.org' }),
      await client.get('/api/bookmarks/x'),
      await client.patch('/api/bookmarks/x', { title: 'x' }),
      await client.delete('/api/bookmarks/x'),
      await client.post('/api/link-preview', { url: 'https://example.org' }),
      await client.get(`/api/assets/${'a'.repeat(64)}`),
    ]) {
      await expectApiError(res, 401, 'UNAUTHORIZED');
    }
  });

  it("hides other users' bookmarks behind 404", async () => {
    const { app, db, client } = await signedIn();
    const mine = await create(client, { url: 'https://example.org/' });
    setRegistrationOpen(db, true);
    const other = createClient(app);
    await other.post('/api/auth/register', bob);

    await expectApiError(await other.get(`/api/bookmarks/${mine.id}`), 404, 'NOT_FOUND');
    await expectApiError(
      await other.patch(`/api/bookmarks/${mine.id}`, { title: 'x' }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(await other.delete(`/api/bookmarks/${mine.id}`), 404, 'NOT_FOUND');
    const list = bookmarkListResponseSchema.parse(await (await other.get('/api/bookmarks')).json());
    expect(list.items).toHaveLength(0);
  });
});

describe('POST /api/bookmarks', () => {
  it('saves immediately and fetches metadata in the background', async () => {
    const { client, services } = await signedIn();
    const bookmark = await create(client, { url: `${site.origin}/article`, source: 'web' });
    expect(bookmark).toMatchObject({
      url: `${site.origin}/article`,
      title: '',
      status: 'active',
      source: 'web',
      metadataState: 'pending',
      faviconUrl: null,
    });

    expect(await services.worker.runDue()).toBe(1);
    const updated = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(updated).toMatchObject({
      title: 'The Article',
      description: 'Worth reading',
      metadataState: 'done',
    });
    expect(updated.faviconUrl).toMatch(/^\/api\/assets\/[0-9a-f]{64}$/);
    expect(updated.previewImageUrl).toMatch(/^\/api\/assets\/[0-9a-f]{64}$/);
  });

  it('never overwrites what the user entered', async () => {
    const { client, services } = await signedIn();
    const bookmark = await create(client, {
      url: `${site.origin}/article`,
      title: 'My title',
      description: 'My words',
      note: '**Note**',
      status: 'catalog',
    });
    await services.worker.runDue();
    const updated = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(updated).toMatchObject({
      title: 'My title',
      description: 'My words',
      note: '**Note**',
      status: 'catalog',
    });
  });

  it('marks metadata as failed for pages that are gone', async () => {
    const { client, services, db } = await signedIn();
    const bookmark = await create(client, { url: `${site.origin}/gone` });
    await services.worker.runDue();
    const updated = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(updated.metadataState).toBe('failed');
    expect(db.select().from(jobs).get()?.status).toBe('failed'); // 410 is not retried
  });

  it('defaults the source to api', async () => {
    const { client } = await signedIn();
    expect((await create(client, { url: 'https://example.org/' })).source).toBe('api');
  });

  it.each(['javascript:alert(1)', 'not a url', 'ftp://example.org/'])('rejects %s', async (url) => {
    const { client } = await signedIn();
    await expectApiError(await client.post('/api/bookmarks', { url }), 400, 'VALIDATION_FAILED');
  });
});

describe('GET /api/bookmarks', () => {
  it('lists newest first with cursor pagination and hides trashed bookmarks', async () => {
    const { client } = await signedIn();
    const created: Bookmark[] = [];
    for (let i = 0; i < 5; i++)
      created.push(await create(client, { url: `https://example.org/${String(i)}` }));
    await client.delete(`/api/bookmarks/${created[2]?.id ?? ''}`);

    const first = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks?limit=2')).json(),
    );
    expect(first.items.map((b) => b.url)).toEqual([
      'https://example.org/4',
      'https://example.org/3',
    ]);
    expect(first.nextCursor).not.toBeNull();

    const second = bookmarkListResponseSchema.parse(
      await (await client.get(`/api/bookmarks?limit=2&cursor=${first.nextCursor ?? ''}`)).json(),
    );
    expect(second.items.map((b) => b.url)).toEqual([
      'https://example.org/1',
      'https://example.org/0',
    ]);
    expect(second.nextCursor).toBeNull();

    const trashed = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks?status=trashed')).json(),
    );
    expect(trashed.items.map((b) => b.url)).toEqual(['https://example.org/2']);
  });

  it('validates the query', async () => {
    const { client } = await signedIn();
    await expectApiError(await client.get('/api/bookmarks?limit=1000'), 400, 'VALIDATION_FAILED');
  });
});

describe('PATCH and DELETE /api/bookmarks/{id}', () => {
  it('updates fields', async () => {
    const { client } = await signedIn();
    const bookmark = await create(client, { url: 'https://example.org/' });
    const res = await client.patch(`/api/bookmarks/${bookmark.id}`, {
      title: 'New',
      pinned: true,
      readState: 'read',
    });
    expect(bookmarkSchema.parse(await res.json())).toMatchObject({
      title: 'New',
      pinned: true,
      readState: 'read',
    });
  });

  it('refetches metadata when the URL changes', async () => {
    const { client, services, db } = await signedIn();
    const bookmark = await create(client, { url: `${site.origin}/article` });
    await services.worker.runDue();
    const res = await client.patch(`/api/bookmarks/${bookmark.id}`, {
      url: `${site.origin}/other`,
      title: '',
    });
    expect(bookmarkSchema.parse(await res.json()).metadataState).toBe('pending');
    await services.worker.runDue();
    const row = db.select().from(bookmarks).where(eq(bookmarks.id, bookmark.id)).get();
    expect(row).toMatchObject({
      title: 'Other',
      normalizedUrl: `https://127.0.0.1:${String(site.port)}/other`,
    });
  });

  it('rejects empty updates and trashing via PATCH', async () => {
    const { client } = await signedIn();
    const bookmark = await create(client, { url: 'https://example.org/' });
    await expectApiError(
      await client.patch(`/api/bookmarks/${bookmark.id}`, {}),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.patch(`/api/bookmarks/${bookmark.id}`, { status: 'trashed' }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('setting a status restores a trashed bookmark', async () => {
    const { client, db } = await signedIn();
    const bookmark = await create(client, { url: 'https://example.org/', status: 'catalog' });
    await client.delete(`/api/bookmarks/${bookmark.id}`);
    const res = await client.patch(`/api/bookmarks/${bookmark.id}`, { status: 'catalog' });
    expect(bookmarkSchema.parse(await res.json()).status).toBe('catalog');
    expect(
      db.select().from(bookmarks).where(eq(bookmarks.id, bookmark.id)).get()?.trashedAt,
    ).toBeNull();
    const list = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks')).json(),
    );
    expect(list.items.map((b) => b.id)).toContain(bookmark.id);
  });

  it('loads the metadata of a bookmark restored before it was loaded (review 3, N-K5)', async () => {
    const { client, db, services } = await signedIn();
    const bookmark = await create(client, { url: 'https://example.org/' });
    await client.delete(`/api/bookmarks/${bookmark.id}`);
    // The job skips trashed bookmarks: still pending afterwards.
    await services.worker.runDue();
    const queuedJobs = () =>
      db
        .select()
        .from(jobs)
        .all()
        .filter((job) => job.type === FETCH_METADATA && job.status === 'queued');
    expect(queuedJobs()).toEqual([]);
    await client.patch(`/api/bookmarks/${bookmark.id}`, { status: 'active' });
    expect(queuedJobs()).toHaveLength(1);
  });

  it('queues waiting metadata on start, once per bookmark and not for the trash', async () => {
    const { client, db } = await signedIn();
    const queued = () =>
      db
        .select()
        .from(jobs)
        .all()
        .filter((job) => job.type === FETCH_METADATA && job.status === 'queued');
    const waiting = await create(client, { url: 'https://waiting.example/' });
    const failed = await create(client, { url: 'https://failed.example/' });
    const trashed = await create(client, { url: 'https://trashed.example/' });
    await client.delete(`/api/bookmarks/${trashed.id}`);
    // As after an update that resets failed fetches (migration 0040), with no job left.
    db.delete(jobs).run();
    db.update(bookmarks).set({ metadataState: 'pending' }).where(eq(bookmarks.id, failed.id)).run();
    expect(enqueuePendingMetadataJobs(db)).toBe(2);
    expect(
      queued()
        .map((job) => (job.payload as { bookmarkId: string }).bookmarkId)
        .sort(),
    ).toEqual([waiting.id, failed.id].sort());
    // A second start keeps the queued jobs and adds none.
    expect(enqueuePendingMetadataJobs(db)).toBe(0);
  });

  it('DELETE moves the bookmark to the trash', async () => {
    const { client, db } = await signedIn();
    const bookmark = await create(client, { url: 'https://example.org/' });
    expect((await client.delete(`/api/bookmarks/${bookmark.id}`)).status).toBe(204);
    const row = db.select().from(bookmarks).where(eq(bookmarks.id, bookmark.id)).get();
    expect(row?.status).toBe('trashed');
    expect(row?.trashedAt).toBeInstanceOf(Date);
  });
});

describe('POST /api/link-preview', () => {
  it('returns metadata with same-origin image URLs', async () => {
    const { client } = await signedIn();
    const res = await client.post('/api/link-preview', { url: `${site.origin}/article` });
    expect(res.status).toBe(200);
    const preview = linkPreviewResponseSchema.parse(await res.json());
    expect(preview).toMatchObject({
      title: 'The Article',
      description: 'Worth reading',
      existingBookmarkId: null,
    });
    expect(preview.faviconUrl).toMatch(/^\/api\/assets\//);
  });

  it('detects URLs that are already saved (normalized)', async () => {
    const { client } = await signedIn();
    const bookmark = await create(client, { url: `${site.origin}/article?utm_source=x` });
    const preview = linkPreviewResponseSchema.parse(
      await (await client.post('/api/link-preview', { url: `${site.origin}/article#top` })).json(),
    );
    expect(preview.existingBookmarkId).toBe(bookmark.id);
  });

  it('refuses private addresses', async () => {
    const { client } = await signedIn();
    const res = await client.post('/api/link-preview', { url: 'http://10.0.0.1/admin' });
    await expectApiError(res, 422, 'URL_NOT_ALLOWED');
  });

  it('reports pages that cannot be fetched', async () => {
    const { client } = await signedIn();
    await expectApiError(
      await client.post('/api/link-preview', { url: `${site.origin}/gone` }),
      502,
      'FETCH_FAILED',
    );
  });
});

describe('GET /api/assets/{id}', () => {
  async function savedAssets() {
    const ctx = await signedIn();
    const bookmark = await create(ctx.client, { url: `${site.origin}/article` });
    await ctx.services.worker.runDue();
    const updated = bookmarkSchema.parse(
      await (await ctx.client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    return { ...ctx, favicon: updated.faviconUrl ?? '', preview: updated.previewImageUrl ?? '' };
  }

  it('serves images with immutable caching', async () => {
    const { client, preview } = await savedAssets();
    const res = await client.get(preview);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG_1X1);
  });

  it('sandboxes SVG images', async () => {
    const { client, favicon } = await savedAssets();
    const res = await client.get(favicon);
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
  });

  it('validates ids and reports unknown assets', async () => {
    const { client } = await signedIn();
    await expectApiError(
      await client.get('/api/assets/..%2F..%2Fhort.db'),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(await client.get(`/api/assets/${'0'.repeat(64)}`), 404, 'NOT_FOUND');
  });
});

describe('POST /api/bookmarks/{id}/opened', () => {
  it('counts openings without touching updatedAt, and they are searchable', async () => {
    const { client, app, db } = await signedIn();
    const used = await create(client, { url: 'https://used.example/', title: 'Used' });
    const idle = await create(client, { url: 'https://idle.example/', title: 'Idle' });
    for (let i = 0; i < 3; i += 1) {
      expect((await client.post(`/api/bookmarks/${used.id}/opened`)).status).toBe(204);
    }
    const after = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${used.id}`)).json(),
    );
    expect(after.openCount).toBe(3);
    expect(after.lastOpenedAt).not.toBeNull();
    expect(after.updatedAt).toBe(used.updatedAt);

    const titles = async (q: string) =>
      bookmarkListResponseSchema
        .parse(await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json())
        .items.map((b) => b.title);
    expect(await titles('opens:3')).toEqual(['Used']);
    expect(await titles('opens:4')).toEqual([]);
    expect(await titles('is:unopened')).toEqual(['Idle']);
    expect(await titles('opened:7d')).toEqual(['Used']);
    // Never opened counts as "not opened since".
    expect(await titles('-opened:7d')).toEqual(['Idle']);

    // Turned off, or in the trash: not counted.
    await client.patch('/api/settings', { trackOpens: false });
    await client.post(`/api/bookmarks/${idle.id}/opened`);
    await client.patch('/api/settings', { trackOpens: true });
    await client.delete(`/api/bookmarks/${idle.id}`);
    await client.post(`/api/bookmarks/${idle.id}/opened`);
    expect(db.select().from(bookmarks).where(eq(bookmarks.id, idle.id)).get()?.openCount).toBe(0);

    // Someone else's bookmark does not exist for you.
    setRegistrationOpen(db, true);
    const other = createClient(app);
    await other.post('/api/auth/register', bob);
    await expectApiError(await other.post(`/api/bookmarks/${used.id}/opened`), 404, 'NOT_FOUND');
  });
});
