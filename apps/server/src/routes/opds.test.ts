import { archives, snapshots } from '@hort/db';
import { bookmarkSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { extractReadable } from '../archive/inline.js';
import { setRegistrationOpen } from '../auth/instance.js';
import { OPDS_PAGE_SIZE } from '../opds/routes.js';
import { createClient, createTestApp, ORIGIN } from '../test/harness.js';
import { epubText, isEpub } from '../uploads/epub-text.js';

const basic = (secret: string, user = 'reader') =>
  `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`;

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const token = async (scope: 'read' | 'write' = 'read') =>
    (
      (await (await client.post('/api/tokens', { name: 'E-reader', scope })).json()) as {
        token: string;
      }
    ).token;
  const opds = (path: string, auth?: string) =>
    ctx.app.request(`${ORIGIN}/opds${path}`, auth ? { headers: { authorization: auth } } : {});
  /** A bookmark, with a reader view unless `reader` is false. */
  const save = async (title: string, options: { reader?: boolean } = {}) => {
    const bookmark = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', {
          url: `https://example.org/${encodeURIComponent(title)}`,
          title,
          description: `About ${title}`,
        })
      ).json(),
    );
    if (options.reader !== false) {
      const readable = extractReadable(
        `<html><head><title>${title}</title></head><body><article><h1>${title}</h1>${`<p>Words about ${title} to read on an e-reader. `.repeat(40)}</p></article></body></html>`,
        bookmark.url,
        new Map(),
      );
      const file = ctx.services.archive.files.write(Buffer.from(readable?.html ?? ''), 'html');
      ctx.db
        .insert(snapshots)
        .values({ bookmarkId: bookmark.id, kind: 'readable', mimeType: 'text/html', ...file })
        .run();
      ctx.db
        .insert(archives)
        .values({ bookmarkId: bookmark.id, state: 'done', title, archivedAt: new Date() })
        .run();
    }
    return bookmark;
  };
  const titles = (xml: string) =>
    [...xml.matchAll(/<entry>\s*<id>[^<]*<\/id>\s*<title>([^<]*)<\/title>/g)].map((m) => m[1]);
  return { ...ctx, client, token, opds, save, titles };
}

describe('OPDS catalog (ADR 0103)', () => {
  it('asks for Basic auth and takes only API tokens, never the account password', async () => {
    const { opds, token } = await setup();
    const anonymous = await opds('');
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('www-authenticate')).toContain('Basic realm="Hort"');
    expect((await opds('', basic('correct horse', 'ada@example.org'))).status).toBe(401);
    expect((await opds('', basic('hort_nope'))).status).toBe(401);

    const res = await opds('', basic(await token()));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('profile=opds-catalog;kind=navigation');
    const xml = await res.text();
    expect(xml).toContain(`href="${ORIGIN}/opds/recent"`);
    expect(xml).toContain(`href="${ORIGIN}/opds/unread"`);
    expect(xml).toContain(`href="${ORIGIN}/opds/collections"`);
  });

  it('ignores Basic auth on the rest of the API', async () => {
    const { app, token } = await setup();
    const res = await app.request(`${ORIGIN}/api/bookmarks`, {
      headers: { authorization: basic(await token()) },
    });
    expect(res.status).toBe(401);
  });

  it('slows down after too many wrong tokens, but lets the right one in', async () => {
    const { opds, token } = await setup();
    const good = basic(await token());
    for (let i = 0; i < 20; i++)
      expect((await opds('', basic(`hort_wrong${String(i)}`))).status).toBe(401);
    const limited = await opds('', basic('hort_wrong'));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).not.toBeNull();
    expect((await opds('', good)).status).toBe(200);
  });

  it('lists articles with a reader view, newest first, unread and by collection', async () => {
    const { client, opds, save, titles, token } = await setup();
    const auth = basic(await token());
    const first = await save('First');
    await save('No reader', { reader: false });
    const second = await save('Second');
    const trashed = await save('Trashed');
    await client.delete(`/api/bookmarks/${trashed.id}`);
    await client.patch(`/api/bookmarks/${first.id}`, { readState: 'read' });

    const recent = await (await opds('/recent', auth)).text();
    expect(titles(recent)).toEqual(['Second', 'First']);
    expect(recent).toContain(`href="${ORIGIN}/opds/bookmarks/${second.id}/epub"`);
    expect(recent).toContain('<author><name>example.org</name></author>');
    expect(recent).toContain('<summary type="text">About Second</summary>');
    expect(titles(await (await opds('/unread', auth)).text())).toEqual(['Second']);

    const reading = (await (await client.post('/api/collections', { name: 'Reading' })).json()) as {
      id: string;
    };
    const inner = (await (
      await client.post('/api/collections', { name: 'Long reads', parentId: reading.id })
    ).json()) as { id: string };
    await client.patch(`/api/bookmarks/${first.id}`, { collectionIds: [inner.id] });
    const smart = (await (
      await client.post('/api/collections', { name: 'Seconds', smartQuery: 'Second' })
    ).json()) as { id: string };

    const list = await (await opds('/collections', auth)).text();
    expect(titles(list)).toEqual(['Reading', 'Seconds']);
    const collection = await (await opds(`/collections/${reading.id}`, auth)).text();
    expect(titles(collection)).toEqual(['All of “Reading” as one book', 'Long reads', 'First']);
    expect(collection).toContain(`href="${ORIGIN}/opds/collections/${reading.id}/epub"`);
    expect(titles(await (await opds(`/collections/${smart.id}`, auth)).text())).toEqual(['Second']);

    const book = await opds(`/collections/${reading.id}/epub`, auth);
    expect(book.status).toBe(200);
    expect(book.headers.get('content-disposition')).toContain('Reading.epub');
    expect(epubText(Buffer.from(await book.arrayBuffer()))).toContain('Words about First');
  });

  it('searches and pages', async () => {
    const { opds, save, titles, token } = await setup();
    const auth = basic(await token());
    for (let i = 0; i < OPDS_PAGE_SIZE + 2; i++) await save(`Quokka ${String(i)}`);
    await save('Wombat');

    const search = await (await opds('/search?q=wombat', auth)).text();
    expect(titles(search)).toEqual(['Wombat']);
    expect(titles(await (await opds('/search?q=', auth)).text())).toEqual([]);

    const page1 = await (await opds('/search?q=quokka', auth)).text();
    expect(titles(page1)).toHaveLength(OPDS_PAGE_SIZE);
    expect(page1).toContain(`<link rel="next" href="${ORIGIN}/opds/search?q=quokka&amp;page=2"`);
    const page2 = await (await opds('/search?q=quokka&page=2', auth)).text();
    expect(titles(page2)).toEqual(['Quokka 1', 'Quokka 0']);
    expect(page2).not.toContain('rel="next"');
    expect(page2).toContain('rel="previous"');

    const open = await (await opds('/search.xml', auth)).text();
    expect(open).toContain(`template="${ORIGIN}/opds/search?q={searchTerms}"`);
  });

  it('downloads one article as an e-book and keeps other people out', async () => {
    const { app, db, opds, save, token } = await setup();
    const auth = basic(await token());
    const article = await save('Long read');
    const res = await opds(`/bookmarks/${article.id}/epub`, auth);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/epub+zip');
    const book = Buffer.from(await res.arrayBuffer());
    expect(isEpub(book)).toBe(true);
    expect(epubText(book)).toContain('Words about Long read');

    // Someone else's token sees nothing of Ada's.
    setRegistrationOpen(db, true);
    const other = createClient(app);
    await other.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    const bobToken = (
      (await (await other.post('/api/tokens', { name: 'Bob', scope: 'read' })).json()) as {
        token: string;
      }
    ).token;
    const bob = basic(bobToken);
    expect((await opds(`/bookmarks/${article.id}/epub`, bob)).status).toBe(404);
    const bobRecent = await (await opds('/recent', bob)).text();
    expect(bobRecent).not.toContain('Long read');
  });
});
