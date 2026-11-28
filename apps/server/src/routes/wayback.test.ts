import { bookmarkSchema } from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { snapshotUrl } from '../wayback/service.js';
import { createClient, createTestApp } from '../test/harness.js';
import { startFixtureServer } from '../test/http-fixture.js';

let site: Awaited<ReturnType<typeof startFixtureServer>>;
const asked: string[] = [];
beforeAll(async () => {
  site = await startFixtureServer({
    '/wayback/available': (req, res) => {
      const url = new URL(req.url ?? '/', 'http://x');
      asked.push(url.searchParams.get('url') ?? '');
      const found = url.searchParams.get('url')?.includes('gone-but-archived');
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          archived_snapshots: found
            ? {
                closest: {
                  available: true,
                  status: '200',
                  url: `http://web.archive.org/web/2020/${url.searchParams.get('url') ?? ''}`,
                  timestamp: '20200101000000',
                },
              }
            : {},
        }),
      );
    },
  });
});
afterAll(async () => {
  await site.close();
});

describe('Wayback Machine lookup', () => {
  it('is opt-in and looks up broken links without an own copy once', async () => {
    const ctx = createTestApp({ WAYBACK_API_URL: `${site.origin}/wayback/available` });
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const drain = async () => {
      while ((await ctx.services.worker.runDue()) > 0);
    };
    const save = async (path: string) =>
      bookmarkSchema.parse(
        await (await client.post('/api/bookmarks', { url: `${site.origin}${path}` })).json(),
      );
    const archived = await save('/gone-but-archived');
    const lost = await save('/gone-for-good');
    await drain();
    for (const b of [archived, lost]) await client.post(`/api/bookmarks/${b.id}/check`);
    await drain();
    expect(asked).toEqual([]);

    // Opting in looks up the broken links found so far.
    await client.patch('/api/settings', { waybackLookup: true });
    await drain();
    expect(asked.sort()).toEqual([
      `${site.origin}/gone-but-archived`,
      `${site.origin}/gone-for-good`,
    ]);
    const get = async (id: string) =>
      bookmarkSchema.parse(await (await client.get(`/api/bookmarks/${id}`)).json());
    expect((await get(archived.id)).linkCheck?.waybackUrl).toBe(
      `https://web.archive.org/web/2020/${site.origin}/gone-but-archived`,
    );
    expect((await get(lost.id)).linkCheck?.waybackUrl).toBeNull();

    // Checking again while still broken does not ask again.
    await client.post(`/api/bookmarks/${lost.id}/check`);
    await drain();
    expect(asked).toHaveLength(2);
  });

  it('only accepts https snapshots on web.archive.org', () => {
    const answer = (url: string, status = '200') => ({
      archived_snapshots: { closest: { available: true, url, status } },
    });
    expect(snapshotUrl(answer('http://web.archive.org/web/1/x'))).toBe(
      'https://web.archive.org/web/1/x',
    );
    expect(snapshotUrl(answer('https://evil.example/web/1/x'))).toBeNull();
    expect(snapshotUrl(answer('http://web.archive.org/web/1/x', '404'))).toBeNull();
    expect(snapshotUrl({ archived_snapshots: {} })).toBeNull();
    expect(snapshotUrl('nonsense')).toBeNull();
  });
});
