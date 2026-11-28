import { feedInfoSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const collection = async (body: Record<string, unknown>) =>
    ((await (await client.post('/api/collections', body)).json()) as { id: string }).id;
  return { ...ctx, client, collection };
}

describe('RSS feeds', () => {
  it('serves the newest bookmarks of a collection with a secret, replaceable address', async () => {
    const { client, collection, app, db } = await setup();
    const work = await collection({ name: 'Work & Tools' });
    const sub = await collection({ name: 'Sub', parentId: work });
    await client.post('/api/bookmarks', {
      url: 'https://one.example/',
      title: 'One <b>',
      description: 'First',
      tags: ['dev'],
      collectionIds: [work],
    });
    await client.post('/api/bookmarks', {
      url: 'https://two.example/',
      title: 'Two',
      note: 'secret note',
      collectionIds: [sub],
    });
    await client.post('/api/bookmarks', { url: 'https://elsewhere.example/', title: 'Elsewhere' });

    const off = feedInfoSchema.parse(
      await (await client.get(`/api/collections/${work}/feed`)).json(),
    );
    expect(off.url).toBeNull();
    const on = feedInfoSchema.parse(
      await (await client.put(`/api/collections/${work}/feed`)).json(),
    );
    expect(on.url).toMatch(/\/api\/public\/feeds\/[\w-]{32}$/);
    const path = new URL(on.url ?? '').pathname;

    // No sign-in needed: the address is the credential.
    const reader = createClient(app);
    const res = await reader.get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/rss+xml');
    const xml = await res.text();
    expect(xml).toContain('<title>Work &amp; Tools</title>');
    expect(xml).toContain('<title>One &lt;b&gt;</title>');
    expect(xml).toContain('<category>dev</category>');
    expect(xml).toContain('<title>Two</title>');
    expect(xml).not.toContain('Elsewhere');
    expect(xml).not.toContain('secret note');
    expect(xml.indexOf('Two')).toBeLessThan(xml.indexOf('One'));
    expect(
      feedInfoSchema.parse(await (await client.get(`/api/collections/${work}/feed`)).json())
        .lastFetchedAt,
    ).not.toBeNull();

    // A new address replaces the old one; turning it off ends it.
    const again = feedInfoSchema.parse(
      await (await client.put(`/api/collections/${work}/feed`)).json(),
    );
    expect(again.url).not.toBe(on.url);
    await expectApiError(await reader.get(path), 404, 'NOT_FOUND');
    await client.delete(`/api/collections/${work}/feed`);
    await expectApiError(await reader.get(new URL(again.url ?? '').pathname), 404, 'NOT_FOUND');

    // Only the owner manages it.
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await bob.put(`/api/collections/${work}/feed`), 404, 'NOT_FOUND');
  });

  it('feeds a smart list with its search results', async () => {
    const { client, collection, app } = await setup();
    await client.post('/api/bookmarks', {
      url: 'https://rust.example/',
      title: 'Rust',
      tags: ['rust'],
    });
    await client.post('/api/bookmarks', { url: 'https://go.example/', title: 'Go', tags: ['go'] });
    const smart = await collection({ name: 'Rusty', smartQuery: 'tag:rust' });
    const on = feedInfoSchema.parse(
      await (await client.put(`/api/collections/${smart}/feed`)).json(),
    );
    const xml = await (await createClient(app).get(new URL(on.url ?? '').pathname)).text();
    expect(xml).toContain('<title>Rust</title>');
    expect(xml).not.toContain('<title>Go</title>');
    expect(xml).toContain('<description>tag:rust</description>');
  });
});
