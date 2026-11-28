import { importResultSchema } from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { startFixtureServer } from '../test/http-fixture.js';

let site: Awaited<ReturnType<typeof startFixtureServer>>;
const story = (id: number, href: string, title: string) =>
  `<tr class='athing submission' id='${String(id)}'><td><span class="titleline"><a href="${href}">${title}</a></span></td></tr>`;

beforeAll(async () => {
  site = await startFixtureServer({
    '/favorites': (req, res) => {
      const url = new URL(req.url ?? '/', 'http://x');
      const user = url.searchParams.get('id');
      const page = url.searchParams.get('p');
      res.writeHead(200, { 'content-type': 'text/html' });
      if (user !== 'ada') {
        res.end('<table></table>');
      } else if (page === '1') {
        res.end(
          `<table>${story(1, 'https://one.example/', 'One')}${story(2, 'item?id=2', 'Ask HN: Two?')}</table><a class="morelink" href="favorites?id=ada&p=2">More</a>`,
        );
      } else {
        res.end(`<table>${story(3, 'https://three.example/', 'Three')}</table>`);
      }
    },
  });
});
afterAll(async () => {
  await site.close();
});

describe('Hacker News favorites import', () => {
  it('reads all favorites pages of a user into the collection "Hacker News"', async () => {
    const ctx = createTestApp({ HACKERNEWS_URL: site.origin });
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const result = importResultSchema.parse(
      await (await client.post('/api/imports/hackernews', { username: 'ada' })).json(),
    );
    expect(result).toMatchObject({ format: 'hackernews', created: 3 });
    const list = (await (await client.get('/api/bookmarks')).json()) as {
      items: { url: string; collectionPaths: string[] }[];
    };
    expect(list.items.map((b) => b.url).sort()).toEqual([
      'https://news.ycombinator.com/item?id=2',
      'https://one.example/',
      'https://three.example/',
    ]);
    expect(list.items[0]?.collectionPaths).toEqual(['Hacker News']);

    await expectApiError(
      await client.post('/api/imports/hackernews', { username: 'nobody' }),
      422,
      'INVALID_IMPORT_FILE',
    );
    await expectApiError(
      await client.post('/api/imports/hackernews', { username: 'a b' }),
      400,
      'VALIDATION_FAILED',
    );
  });
});
