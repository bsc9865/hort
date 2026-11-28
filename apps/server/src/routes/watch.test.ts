import { pageWatches, eq } from '@hort/db';
import {
  bookmarkListResponseSchema,
  bookmarkSchema,
  pageChangesSchema,
  rediscoverSchema,
} from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pageParagraphs } from '../watch/extract.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { startFixtureServer } from '../test/http-fixture.js';

let version = 1;
let site: Awaited<ReturnType<typeof startFixtureServer>>;
const article = (paragraphs: string[]) =>
  `<!doctype html><html><head><title>Changing</title></head><body>
  <nav>Home · Visited at ${String(Date.now())}</nav>
  <article><h1>Release notes</h1>${paragraphs.map((p) => `<p>${p}</p>`).join('')}</article>
  <footer>© ${String(Math.random())}</footer></body></html>`;
const filler = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `Paragraph ${String(i + 1)} of the notes, long enough for the reader to treat this page as an article worth keeping.`,
  );

beforeAll(async () => {
  site = await startFixtureServer({
    '/changing': (_req, res) =>
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end(
          article(
            version === 1
              ? [...filler(5), 'Version one is out.']
              : [...filler(5), 'Version two is out, with dark mode.'],
          ),
        ),
    '/file.pdf': (_req, res) =>
      res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF'),
  });
});
afterAll(async () => {
  await site.close();
});

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  return { ...ctx, client };
}

describe('change detection', () => {
  it('watches a page, notices a change and shows a paragraph diff', async () => {
    version = 1;
    const { client, db } = await setup();
    const created = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', {
          url: `${site.origin}/changing`,
          title: 'Release notes',
          watchChanges: true,
        })
      ).json(),
    );
    expect(created.watch).toMatchObject({ checkedAt: null, changedAt: null, unseen: false });
    const check = async () =>
      pageChangesSchema.parse(
        await (await client.post(`/api/bookmarks/${created.id}/changes/check`)).json(),
      );

    // Baseline, then an unchanged check: the nav and footer noise does not count.
    expect((await check()).watch).toMatchObject({ changedAt: null, lastError: null });
    expect((await check()).watch?.changedAt).toBeNull();

    version = 2;
    const changed = await check();
    expect(changed.watch).toMatchObject({ unseen: true });
    expect(changed.diff.filter((part) => part.kind !== 'same')).toEqual([
      { kind: 'added', text: 'Version two is out, with dark mode.' },
      { kind: 'removed', text: 'Version one is out.' },
    ]);
    const titles = async (q: string) =>
      bookmarkListResponseSchema
        .parse(await (await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).json())
        .items.map((b) => b.title);
    expect(await titles('is:changed')).toEqual(['Release notes']);
    expect(await titles('is:watched')).toEqual(['Release notes']);
    expect(
      rediscoverSchema
        .parse(await (await client.get('/api/rediscover')).json())
        .changed.map((b) => b.title),
    ).toEqual(['Release notes']);

    expect((await client.post(`/api/bookmarks/${created.id}/changes/seen`)).status).toBe(204);
    expect(await titles('is:changed')).toEqual([]);
    // The next check is due in a week.
    const row = db.select().from(pageWatches).where(eq(pageWatches.bookmarkId, created.id)).get();
    expect((row?.dueAt.getTime() ?? 0) - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);

    // Stop watching.
    await client.patch(`/api/bookmarks/${created.id}`, { watchChanges: false });
    expect(
      pageChangesSchema.parse(
        await (await client.get(`/api/bookmarks/${created.id}/changes`)).json(),
      ).watch,
    ).toBeNull();
    await expectApiError(
      await client.post(`/api/bookmarks/${created.id}/changes/check`),
      409,
      'CONFLICT',
    );
  });

  it('records failures and retries the next day; background runs check due pages', async () => {
    const { client, services } = await setup();
    const pdf = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: `${site.origin}/file.pdf`, watchChanges: true })
      ).json(),
    );
    const gone = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: `${site.origin}/missing`, watchChanges: true })
      ).json(),
    );
    while ((await services.worker.runDue()) > 0);
    const state = async (id: string) =>
      pageChangesSchema.parse(await (await client.get(`/api/bookmarks/${id}/changes`)).json())
        .watch;
    expect((await state(pdf.id))?.lastError).toBe('Not a web page');
    expect((await state(gone.id))?.lastError).toBe('HTTP 404');
  });

  it('extracts the main text as paragraphs', () => {
    expect(
      pageParagraphs(
        '<html><body><nav>Menu</nav><main><h2>Title</h2><ul><li><p>Item</p></li></ul></main><footer>x</footer></body></html>',
      ),
    ).toEqual(['Title', 'Item']);
  });
});
