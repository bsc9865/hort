import { archives, snapshots } from '@hort/db';
import { bookmarkSchema, readerResponseSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { extractReadable } from './inline.js';
import { parseReaderDocument, sanitizeArticle } from './sanitize.js';

describe('sanitizeArticle', () => {
  it('keeps text structure and drops everything active', () => {
    const html = sanitizeArticle(`
      <h2 onclick="x()">Heading</h2>
      <p style="color:red" class="lead">Text <a href="javascript:alert(1)">bad</a>
      <a href="https://example.org/" onmouseover="x()">good</a></p>
      <script>alert(1)</script><style>body{}</style>
      <iframe src="https://evil.example/"></iframe>
      <img src="https://tracker.example/pixel.gif" alt="remote">
      <img src="data:image/png;base64,AAAA" alt="inline" onerror="x()">
      <img src="data:text/html;base64,PHNjcmlwdD4=" alt="html as image">
      <custom-widget><em>kept text</em></custom-widget>
      <form><input value="x"></form><svg><script>alert(1)</script></svg>
      <!-- comment -->`);
    expect(html).toContain('<h2>Heading</h2>');
    expect(html).toContain('<p>Text <a>bad</a>');
    expect(html).toContain(
      '<a target="_blank" rel="noopener noreferrer nofollow" href="https://example.org/">good</a>',
    );
    expect(html).toContain('<img src="data:image/png;base64,AAAA" alt="inline">');
    expect(html).toContain('<em>kept text</em>');
    for (const forbidden of [
      'script',
      'style',
      'iframe',
      'tracker.example',
      'onerror',
      'onclick',
      'javascript:',
      'data:text/html',
      'form',
      'svg',
      'comment',
      'custom-widget',
      'class=',
    ]) {
      expect(html).not.toContain(forbidden);
    }
  });

  it('splits the stored reader document', () => {
    const article = extractReadable(
      `<html lang="de"><head><title>T</title><meta name="author" content="Ada"></head><body><article><h1>Titel</h1>${'<p>Ein langer Absatz mit vielen Wörtern darin. '.repeat(20)}</p></article></body></html>`,
      'https://example.org/',
      new Map(),
      'de',
    );
    const parsed = parseReaderDocument(article?.html ?? '');
    expect(parsed.lang).toBe('de');
    expect(parsed.body).not.toContain('<h1>');
    expect(parsed.text).toContain('Ein langer Absatz');
  });
});

describe('reader API', () => {
  async function setup() {
    const ctx = createTestApp();
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const bookmark = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: 'https://example.org/post', title: 'Post' })
      ).json(),
    );
    const archive = () => {
      const readable = extractReadable(
        `<html><head><title>Long read</title></head><body><article><h1>Long read</h1>${'<p>Words to read in the reader view. '.repeat(100)}</p><script>x()</script></article></body></html>`,
        'https://example.org/post',
        new Map(),
      );
      const file = ctx.services.archive.files.write(Buffer.from(readable?.html ?? ''), 'html');
      ctx.db
        .insert(snapshots)
        .values({
          bookmarkId: bookmark.id,
          kind: 'readable',
          mimeType: 'text/html',
          text: 'x',
          ...file,
        })
        .run();
      ctx.db
        .insert(archives)
        .values({
          bookmarkId: bookmark.id,
          state: 'done',
          title: 'Long read',
          archivedAt: new Date(),
        })
        .run();
    };
    return { ...ctx, client, bookmark, archive };
  }

  it('serves the sanitized article with reading time and state', async () => {
    const { client, bookmark, archive } = await setup();
    await expectApiError(
      await client.get(`/api/bookmarks/${bookmark.id}/reader`),
      404,
      'NOT_FOUND',
    );
    archive();
    const reader = readerResponseSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}/reader`)).json(),
    );
    expect(reader).toMatchObject({
      title: 'Long read',
      words: 700,
      minutes: 3,
      progress: 0,
      readState: 'unread',
      url: 'https://example.org/post',
    });
    expect(reader.html).toContain('Words to read');
    expect(reader.html).not.toContain('script');
  });

  it('saves the reading position and marks the bookmark as being read', async () => {
    const { client, bookmark, archive } = await setup();
    archive();
    expect(
      (await client.put(`/api/bookmarks/${bookmark.id}/progress`, { progress: 0.4 })).status,
    ).toBe(204);
    const after = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(after).toMatchObject({ readState: 'reading', readProgress: 0.4 });
    // Offline reading picks only bookmarks with a reader view (ADR 0079).
    expect(after.archive?.readable).toBe(true);
    await client.put(`/api/bookmarks/${bookmark.id}/progress`, { progress: 0.7 });
    const reader = readerResponseSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}/reader`)).json(),
    );
    expect(reader.progress).toBe(0.7);

    // A read bookmark stays read.
    await client.patch(`/api/bookmarks/${bookmark.id}`, { readState: 'read' });
    await client.put(`/api/bookmarks/${bookmark.id}/progress`, { progress: 0.1 });
    const read = bookmarkSchema.parse(
      await (await client.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(read.readState).toBe('read');
    await expectApiError(
      await client.put(`/api/bookmarks/${bookmark.id}/progress`, { progress: 2 }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it("does not show or change other users' reading", async () => {
    const { app, db, bookmark, archive } = await setup();
    archive();
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await bob.get(`/api/bookmarks/${bookmark.id}/reader`), 404, 'NOT_FOUND');
    await expectApiError(
      await bob.put(`/api/bookmarks/${bookmark.id}/progress`, { progress: 0.5 }),
      404,
      'NOT_FOUND',
    );
  });
});
