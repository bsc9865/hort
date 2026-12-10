import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { bookmarkListResponseSchema, subscriptionSchema } from '@hort/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createClient, createTestApp } from '../test/harness.js';

/** A feed server whose items can change between checks; answers 304 to a matching ETag. */
async function feedServer() {
  const state = { items: [] as { id: string; title: string }[], requests: 0 };
  const etag = () => `"${String(state.items.length)}"`;
  const server: Server = createServer((req, res) => {
    state.requests += 1;
    if (req.url === '/page') {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<html><title>x</title></html>');
      return;
    }
    if (req.url === '/blog') {
      res
        .writeHead(200, { 'content-type': 'text/html' })
        .end(
          '<html><head><link rel="stylesheet" href="/s.css"><link rel="alternate" type="application/rss+xml" title="Feed" href="/feed.xml"></head></html>',
        );
      return;
    }
    if (req.headers['if-none-match'] === etag()) {
      res.writeHead(304).end();
      return;
    }
    const items = state.items
      .map(
        (item, i) =>
          `<item><title>${item.title}</title><link>/a/${item.id}</link><guid>${item.id}</guid><pubDate>${new Date(Date.UTC(2026, 11, 1 + i)).toUTCString()}</pubDate></item>`,
      )
      .join('');
    res
      .writeHead(200, { 'content-type': 'application/rss+xml', etag: etag() })
      .end(
        `<?xml version="1.0"?><rss version="2.0"><channel><title>Test Feed</title>${items}</channel></rss>`,
      );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${String(port)}`, state, server };
}

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const feed = await feedServer();
  servers.push(feed.server);
  const titles = async (q = '') =>
    bookmarkListResponseSchema
      .parse(await (await client.get(`/api/bookmarks?limit=100${q}`)).json())
      .items.map((b) => b.title)
      .sort();
  return { ...ctx, client, feed, titles };
}

describe('subscribed feeds (ADR 0094)', () => {
  it('starts with the newest five entries, then saves each new one once', async () => {
    const { client, feed, titles, services } = await setup();
    feed.state.items = Array.from({ length: 7 }, (_, i) => ({
      id: `e${String(i)}`,
      title: `Entry ${String(i)}`,
    }));
    const collection = (await (await client.post('/api/collections', { name: 'News' })).json()) as {
      id: string;
    };
    const res = await client.post('/api/subscriptions', {
      url: `${feed.base}/feed.xml`,
      collectionId: collection.id,
      tags: ['news'],
    });
    expect(res.status).toBe(201);
    const sub = subscriptionSchema.parse(await res.json());
    expect(sub).toMatchObject({ title: 'Test Feed', savedCount: 5, lastOk: true, tags: ['news'] });
    expect(await titles()).toEqual(['Entry 2', 'Entry 3', 'Entry 4', 'Entry 5', 'Entry 6']);
    expect(await titles(`&q=${encodeURIComponent('tag:news')}`)).toHaveLength(5);

    // Unchanged feed: 304, nothing new.
    await client.post(`/api/subscriptions/${sub.id}/check`, {});
    while ((await services.worker.runDue()) > 0);
    expect(await titles()).toHaveLength(5);

    // A new entry arrives; a deleted bookmark from the feed does not come back.
    const list = bookmarkListResponseSchema.parse(
      await (await client.get('/api/bookmarks?limit=100')).json(),
    );
    const gone = list.items.find((b) => b.title === 'Entry 6');
    await client.delete(`/api/bookmarks/${gone?.id ?? ''}?permanent=true`);
    feed.state.items.push({ id: 'e7', title: 'Entry 7' });
    await client.post(`/api/subscriptions/${sub.id}/check`, {});
    while ((await services.worker.runDue()) > 0);
    const after = await titles();
    expect(after).toContain('Entry 7');
    expect(after).not.toContain('Entry 0');
    expect(after).not.toContain('Entry 1');

    // Unsubscribing keeps the bookmarks.
    expect((await client.delete(`/api/subscriptions/${sub.id}`)).status).toBe(204);
    expect(await titles()).toContain('Entry 7');
  });

  it('refuses pages that are no feed and feeds already followed', async () => {
    const { client, feed } = await setup();
    feed.state.items = [{ id: 'x', title: 'X' }];
    const page = await client.post('/api/subscriptions', { url: `${feed.base}/page` });
    expect(page.status).toBe(400);
    const body = JSON.stringify(await page.json());
    expect(body).toContain('not an RSS or Atom feed');
    // A code the app translates at the address field.
    expect(body).toContain('not_a_feed');
    expect((await client.post('/api/subscriptions', { url: `${feed.base}/feed.xml` })).status).toBe(
      201,
    );
    const again = await client.post('/api/subscriptions', { url: `${feed.base}/feed.xml` });
    expect(again.status).toBe(400);
    expect(JSON.stringify(await again.json())).toContain('already_following');
    // Through the blog's page it is the same feed.
    const viaPage = await client.post('/api/subscriptions', { url: `${feed.base}/blog` });
    expect(JSON.stringify(await viaPage.json())).toContain('already_following');
  });

  it('finds the feed a web page points to', async () => {
    const { client, feed } = await setup();
    feed.state.items = [{ id: 'y', title: 'Y' }];
    const created = await client.post('/api/subscriptions', { url: `${feed.base}/blog` });
    expect(created.status).toBe(201);
    expect(((await created.json()) as { url: string }).url).toBe(`${feed.base}/feed.xml`);
  });
});
