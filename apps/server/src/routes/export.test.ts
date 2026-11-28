import { readZip } from '@hort/importers';
import { exportV1Schema, importResultSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { largeExport, SAMPLE_EXPORT } from '../test/bookmark-files.js';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

async function signedIn(email = 'ada@example.org', locale = 'en') {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email, password: 'correct horse', locale });
  const cookie = () => [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  const upload = async (content: string, name = 'file.html') => {
    const form = new FormData();
    form.set('file', new File([content], name));
    const res = await ctx.app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: { cookie: cookie(), origin: ORIGIN },
      body: form,
    });
    return importResultSchema.parse(await res.json());
  };
  return { ...ctx, client, upload };
}

describe('GET /api/export', () => {
  it('downloads the complete JSON export as an attachment', async () => {
    const { client, upload } = await signedIn();
    await upload(SAMPLE_EXPORT);
    const res = await client.get('/api/export?format=json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="hort-export-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    const data = exportV1Schema.parse(await res.json());
    expect(data.bookmarks).toHaveLength(3);
    expect(data.collections).toHaveLength(4);
  });

  it.each([
    ['html', 'text/html', '.html', '<!DOCTYPE NETSCAPE-Bookmark-file-1>'],
    ['csv', 'text/csv', '.csv', 'url,title,description'],
    ['markdown', 'text/markdown', '.md', '# Hort export'],
  ])('downloads %s', async (format, type, extension, start) => {
    const { client, upload } = await signedIn();
    await upload(SAMPLE_EXPORT);
    const res = await client.get(`/api/export?format=${format}`);
    expect(res.headers.get('content-type')).toContain(type);
    expect(res.headers.get('content-disposition')).toContain(extension);
    expect((await res.text()).replace('﻿', '')).toContain(start);
  });

  it('uses the cockpit as folder structure on request', async () => {
    const { client } = await signedIn();
    const tab = (await (await client.post('/api/dashboard/tabs', { name: 'My Tab' })).json()) as {
      id: string;
    };
    const group = (await (
      await client.post('/api/dashboard/groups', { tabId: tab.id, name: 'My Group' })
    ).json()) as {
      id: string;
    };
    await client.post('/api/dashboard/items', {
      groupId: group.id,
      url: 'https://cockpit.example/',
    });
    const html = await (await client.get('/api/export?format=html&structure=cockpit')).text();
    expect(html).toMatch(/<H3>My Tab<\/H3>[\s\S]*<H3>My Group<\/H3>[\s\S]*cockpit\.example/);
  });

  it('labels the Markdown export in the account language', async () => {
    const { client, upload } = await signedIn('de@example.org', 'de');
    await upload(SAMPLE_EXPORT);
    const md = await (await client.get('/api/export?format=markdown')).text();
    expect(md.startsWith('# Hort-Export')).toBe(true);
  });

  it('downloads an Obsidian vault as ZIP with one note per bookmark', async () => {
    const { client, upload } = await signedIn('de@example.org', 'de');
    await upload(SAMPLE_EXPORT);
    const data = exportV1Schema.parse(await (await client.get('/api/export')).json());
    const res = await client.get('/api/export?format=obsidian');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toMatch(/hort-export-.*\.zip/);
    const entries = readZip(Buffer.from(await res.arrayBuffer()));
    const visible = data.bookmarks.filter((b) => b.status !== 'trashed');
    expect(entries).toHaveLength(visible.length);
    expect(entries.every((e) => /^hort-\d{4}-\d{2}-\d{2}\/.+\.md$/.test(e.name))).toBe(true);
    const first = entries[0]?.data.toString('utf8') ?? '';
    expect(first.startsWith('---\ntitle: ')).toBe(true);
    expect(first).toContain('hort-id: ');
  });

  it('only exports the own data', async () => {
    const { app, db, client, upload } = await signedIn();
    await upload(SAMPLE_EXPORT);
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'battery staple' });
    const data = exportV1Schema.parse(await (await bob.get('/api/export')).json());
    expect(data.bookmarks).toHaveLength(0);
    expect(data.collections).toHaveLength(0);
    expect((await client.get('/api/export')).status).toBe(200);
  });

  it('requires a session and a known format', async () => {
    const { app } = createTestApp();
    await expectApiError(await createClient(app).get('/api/export'), 401, 'UNAUTHORIZED');
    const { client } = await signedIn();
    await expectApiError(await client.get('/api/export?format=pdf'), 400, 'VALIDATION_FAILED');
  });

  it('restores a downloaded JSON export through the import endpoint', async () => {
    const { client, upload, app, db } = await signedIn();
    await upload(SAMPLE_EXPORT);
    const json = await (await client.get('/api/export?format=json')).text();

    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'battery staple' });
    const form = new FormData();
    form.set('file', new File([json], 'hort-export.json', { type: 'application/json' }));
    const res = await app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: { cookie: [...bob.cookies].map(([k, v]) => `${k}=${v}`).join('; '), origin: ORIGIN },
      body: form,
    });
    expect(importResultSchema.parse(await res.json())).toMatchObject({
      created: 3,
      collectionsCreated: 4,
    });
  });

  it('rejects broken Hort JSON files', async () => {
    const { app, client } = await signedIn();
    const form = new FormData();
    form.set(
      'file',
      new File(['{"format":"hort-export","version":1,"bookmarks":"nope"}'], 'x.json'),
    );
    const res = await app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: {
        cookie: [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        origin: ORIGIN,
      },
      body: form,
    });
    await expectApiError(res, 422, 'INVALID_IMPORT_FILE');
  });

  it('meets the performance budget: 10,000 bookmarks export in under 5 s per format', async () => {
    const { client, upload } = await signedIn();
    await upload(largeExport(10_000));
    for (const format of ['json', 'html', 'csv', 'markdown']) {
      const started = performance.now();
      const res = await client.get(`/api/export?format=${format}`);
      const body = await res.text();
      const elapsed = performance.now() - started;
      expect(body.length).toBeGreaterThan(100_000);
      expect(elapsed, format).toBeLessThan(5000);
      console.info(`Export ${format}: 10,000 bookmarks in ${String(Math.round(elapsed))} ms`);
    }
  }, 60_000);
});
