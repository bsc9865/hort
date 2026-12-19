import { bookmarks, eq } from '@hort/db';
import { parseQuery } from '@hort/search';
import {
  BOOKMARK_SORTS,
  bookmarkListResponseSchema,
  type BookmarkListResponse,
} from '@hort/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { searchBookmarks } from '../search/execute.js';
import { largeExport } from '../test/bookmark-files.js';
import { ORIGIN, createClient, createTestApp, type TestContext } from '../test/harness.js';

const FILE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Firma</H3><DL><p>
    <DT><H3>Tools</H3><DL><p>
      <DT><A HREF="https://github.com/hort/hort" ADD_DATE="1704067200" TAGS="dev, Übersicht">Hort on GitHub</A>
      <DD>Self-hosted bookmark manager
      <DT><A HREF="https://gist.github.com/x" ADD_DATE="1717200000" TAGS="dev">Gist snippets</A>
    </DL><p>
  </DL><p>
  <DT><H3>Funk</H3><DL><p>
    <DT><A HREF="https://www.darc.de/" ADD_DATE="1735689600" TAGS="ham radio" NOTES="Kurzwelle und Contest">DARC Amateurfunk</A>
    <DT><A HREF="https://notgithub.com/" ADD_DATE="1735689600">Not GitHub at all</A>
    <DT><A HREF="https://example.org/typescript" ADD_DATE="1704067200" NOTES="mentions rust in the note">TypeScript Handbook</A>
    <DT><A HREF="https://rust-lang.org/" ADD_DATE="1704067200">Rust Language</A>
  </DL><p>
</DL><p>`;

let ctx: TestContext;
let client: ReturnType<typeof createClient>;

async function search(q: string, extra = ''): Promise<BookmarkListResponse> {
  const res = await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}${extra}`);
  expect(res.status, q).toBe(200);
  return bookmarkListResponseSchema.parse(await res.json());
}
const titles = async (q: string) => (await search(q)).items.map((b) => b.title);

// The harness closes the database after each test, so every test gets a fresh data set.
beforeEach(async () => {
  ctx = createTestApp();
  client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const form = new FormData();
  form.set('file', new File([FILE], 'b.html'));
  await ctx.app.request(`${ORIGIN}/api/imports`, {
    method: 'POST',
    headers: {
      cookie: [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      origin: ORIGIN,
    },
    body: form,
  });
  const darc = ctx.db
    .select()
    .from(bookmarks)
    .where(eq(bookmarks.url, 'https://www.darc.de/'))
    .get();
  ctx.db
    .update(bookmarks)
    .set({ readState: 'read', pinned: true })
    .where(eq(bookmarks.id, darc?.id ?? ''))
    .run();
  const gist = ctx.db
    .select()
    .from(bookmarks)
    .where(eq(bookmarks.url, 'https://gist.github.com/x'))
    .get();
  ctx.db
    .update(bookmarks)
    .set({ status: 'catalog' })
    .where(eq(bookmarks.id, gist?.id ?? ''))
    .run();
  const handbook = ctx.db
    .select()
    .from(bookmarks)
    .where(eq(bookmarks.url, 'https://example.org/typescript'))
    .get();
  ctx.db
    .update(bookmarks)
    .set({ status: 'trashed', trashedAt: new Date() })
    .where(eq(bookmarks.id, handbook?.id ?? ''))
    .run();
});

describe('text search', () => {
  it('matches word prefixes across title, URL, tags, description and note', async () => {
    expect(await titles('hor')).toEqual(['Hort on GitHub']);
    expect(await titles('self-hosted')).toEqual(['Hort on GitHub']);
    expect(await titles('kurzwel')).toEqual(['DARC Amateurfunk']);
    expect(await titles('radio')).toEqual(['DARC Amateurfunk']);
  });

  it('ranks title matches above note matches', async () => {
    // "rust" is in the title of one bookmark and only in the note of a trashed one.
    expect(await titles('rust is:trashed')).toEqual(['TypeScript Handbook']);
    expect(await titles('rust')).toEqual(['Rust Language']);
  });

  it('requires all words, supports phrases and exclusions', async () => {
    expect(await titles('github hort')).toEqual(['Hort on GitHub']);
    expect(await titles('"bookmark manager"')).toEqual(['Hort on GitHub']);
    expect(await titles('"manager bookmark"')).toEqual([]);
    expect((await titles('github -hort')).sort()).toEqual(['Gist snippets', 'Not GitHub at all']);
    expect(await titles('-github -darc -rust')).toEqual([]);
  });

  it('folds accents and umlauts', async () => {
    expect(await titles('ubersicht')).toEqual(['Hort on GitHub']);
  });

  it('finds words inside words from three letters on, after the full-text hits', async () => {
    // "funk" is no word beginning in "DARC Amateurfunk" (ADR 0091).
    const result = await search('funk');
    expect(result.items.map((b) => b.title)).toEqual(['DARC Amateurfunk']);
    const id = result.items[0]?.id ?? '';
    expect(result.highlights[id]?.title).toBe('DARC Amateur\u0002funk\u0003');
    // Tags count too; two letters only match word beginnings.
    expect(await titles('adio')).toEqual(['DARC Amateurfunk']);
    expect(await titles('nk')).toEqual([]);
    // Every word must be found; exclusions and phrases keep the exact full-text rules.
    expect(await titles('funk darc')).toEqual(['DARC Amateurfunk']);
    expect(await titles('funk rust')).toEqual([]);
    expect(await titles('"funk"')).toEqual([]);
  });

  it('returns highlights with markers', async () => {
    const result = await search('hort');
    const id = result.items[0]?.id ?? '';
    expect(result.highlights[id]?.title).toBe('\u0002Hort\u0003 on GitHub');
  });
});

describe('operators', () => {
  it('tag: matches case-insensitively, also with umlauts; -tag: excludes', async () => {
    expect((await titles('tag:DEV')).sort()).toEqual(['Gist snippets', 'Hort on GitHub']);
    expect(await titles('tag:übersicht')).toEqual(['Hort on GitHub']);
    expect(await titles('tag:"ham radio"')).toEqual(['DARC Amateurfunk']);
    expect(await titles('tag:dev -tag:Übersicht')).toEqual(['Gist snippets']);
    expect(await titles('tag:unknown')).toEqual([]);
  });

  it('site: matches the host and subdomains, not similar names', async () => {
    expect((await titles('site:github.com')).sort()).toEqual(['Gist snippets', 'Hort on GitHub']);
    expect(await titles('site:https://www.darc.de/foo')).toEqual(['DARC Amateurfunk']);
    expect((await titles('-site:github.com')).sort()).toEqual([
      'DARC Amateurfunk',
      'Not GitHub at all',
      'Rust Language',
    ]);
    expect(await titles('site:%')).toEqual([]);
  });

  it('in: matches names and paths including sub-collections', async () => {
    expect((await titles('in:firma')).sort()).toEqual(['Gist snippets', 'Hort on GitHub']);
    expect((await titles('in:"Firma/Tools"')).sort()).toEqual(['Gist snippets', 'Hort on GitHub']);
    expect(await titles('in:Nowhere')).toEqual([]);
  });

  it('is: filters by read state, pin, catalog and trash', async () => {
    expect(await titles('is:read')).toEqual(['DARC Amateurfunk']);
    expect(await titles('is:pinned')).toEqual(['DARC Amateurfunk']);
    expect(await titles('is:catalog')).toEqual(['Gist snippets']);
    expect(await titles('is:trashed')).toEqual(['TypeScript Handbook']);
    expect(await titles('typescript')).toEqual([]); // trash is excluded by default
  });

  it('type: filters by bookmark type', async () => {
    const links = await titles('type:link');
    expect(links.length).toBeGreaterThan(0);
    expect(await titles('type:note')).toEqual([]);
    expect((await titles('-type:note')).sort()).toEqual([...links].sort());
  });

  it('before:/after: filter by the saved date', async () => {
    expect((await titles('after:2025-01-01')).sort()).toEqual([
      'DARC Amateurfunk',
      'Not GitHub at all',
    ]);
    expect(await titles('after:2024-06-01 before:2024-12-31')).toEqual(['Gist snippets']);
  });

  it('combines operators and text', async () => {
    expect(await titles('site:github.com tag:dev hort')).toEqual(['Hort on GitHub']);
  });
});

describe('listing behaviour', () => {
  it('reports the total and paginates with an offset cursor', async () => {
    const page1 = await search('tag:dev', '&limit=1');
    expect(page1).toMatchObject({ total: 2 });
    expect(page1.items).toHaveLength(1);
    const page2 = await search('tag:dev', `&limit=1&cursor=${page1.nextCursor ?? ''}`);
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    expect(page2.items[0]?.id).not.toBe(page1.items[0]?.id);
  });

  it('a query without searchable content falls back to the normal list', async () => {
    const result = await search('...');
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.total).toBeGreaterThanOrEqual(result.items.length);
  });

  it('survives hostile input', async () => {
    for (const q of [
      '"; DROP TABLE bookmarks; --',
      'NEAR(a b)',
      'a OR b NOT',
      '*',
      '"""',
      "' OR 1=1 --",
      'tag:"',
      'in:%',
    ]) {
      expect((await client.get(`/api/bookmarks?q=${encodeURIComponent(q)}`)).status, q).toBe(200);
    }
    expect((await search('github')).items.length).toBeGreaterThan(0);
  });

  it("never returns other users' bookmarks", async () => {
    setRegistrationOpen(ctx.db, true);
    const bob = createClient(ctx.app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'battery staple' });
    const res = bookmarkListResponseSchema.parse(
      await (await bob.get('/api/bookmarks?q=github')).json(),
    );
    expect(res.items).toHaveLength(0);
    expect(res.total).toBe(0);
  });
});

describe('performance budget', () => {
  it('search over 10,000 bookmarks: p95 < 100 ms', async () => {
    const perf = createTestApp();
    const perfClient = createClient(perf.app);
    await perfClient.post('/api/auth/register', {
      email: 'perf@example.org',
      password: 'correct horse',
    });
    const form = new FormData();
    form.set('file', new File([largeExport(10_000)], 'large.html'));
    await perf.app.request(`${ORIGIN}/api/imports`, {
      method: 'POST',
      headers: {
        cookie: [...perfClient.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        origin: ORIGIN,
      },
      body: form,
    });
    const userId =
      perf.db.select({ userId: bookmarks.userId }).from(bookmarks).limit(1).get()?.userId ?? '';
    const queries = [
      'bookmark',
      'bookmark 42',
      'b',
      '"bookmark 99"',
      'tag:tag7',
      'tag:"topic 3" bookmark',
      'site:site123.example',
      'in:"Folder 3 / Group 4"',
      'bookmark -tag:tag1',
      'is:unread after:2017-01-01',
      '-bookmark',
      'path 5',
      // Inside words only (ADR 0091): every bookmark matches by substring.
      'ookmar',
    ];
    const timings: number[] = [];
    for (let round = 0; round < 5; round++) {
      for (const q of queries) {
        const started = performance.now();
        searchBookmarks(perf.db, userId, parseQuery(q), { limit: 50, offset: 0 });
        timings.push(performance.now() - started);
      }
    }
    timings.sort((a, b) => a - b);
    const p95 = timings[Math.floor(timings.length * 0.95)] ?? Number.POSITIVE_INFINITY;
    console.info(
      `Search p95 over 10,000 bookmarks: ${p95.toFixed(1)} ms (max ${(timings.at(-1) ?? 0).toFixed(1)} ms)`,
    );
    expect(p95).toBeLessThan(100);

    // Sorted listings (ADR 0106), first and second page, over the same 10,000 bookmarks.
    const listing: number[] = [];
    for (let round = 0; round < 3; round++) {
      for (const sort of BOOKMARK_SORTS) {
        let started = performance.now();
        const first = (await (
          await perfClient.get(`/api/bookmarks?sort=${sort}&limit=50`)
        ).json()) as { nextCursor: string | null };
        listing.push(performance.now() - started);
        started = performance.now();
        await perfClient.get(
          `/api/bookmarks?sort=${sort}&limit=50&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
        );
        listing.push(performance.now() - started);
      }
    }
    listing.sort((a, b) => a - b);
    const listingP95 = listing[Math.floor(listing.length * 0.95)] ?? Number.POSITIVE_INFINITY;
    console.info(`Sorted listing p95 over 10,000 bookmarks: ${listingP95.toFixed(1)} ms`);
    expect(listingP95).toBeLessThan(100);
  }, 120_000);
});

describe('search modes and how hits were found (ADR 0089)', () => {
  it('tells title matches from archived-text matches and narrows to either', async () => {
    const [handbook] = ctx.db
      .select()
      .from(bookmarks)
      .where(eq(bookmarks.title, 'DARC Amateurfunk'))
      .all();
    // The page text (here: a file's text, searched like an archived page) mentions a word the
    // title does not have.
    ctx.db
      .update(bookmarks)
      .set({ fileText: 'All about zeppelins and airships' })
      .where(eq(bookmarks.id, handbook?.id ?? ''))
      .run();

    const all = await search('zeppelins');
    expect(all.items.map((b) => b.title)).toEqual(['DARC Amateurfunk']);
    expect(all.matchKinds).toEqual({ [handbook?.id ?? '']: 'content' });
    expect(all.tookMs).toBeGreaterThanOrEqual(0);

    const rust = await search('rust');
    const kinds = Object.values(rust.matchKinds ?? {});
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds.every((kind) => kind === 'text')).toBe(true);

    expect((await search('zeppelins', '&mode=text')).items).toEqual([]);
    expect((await search('zeppelins', '&mode=content')).items.map((b) => b.title)).toEqual([
      'DARC Amateurfunk',
    ]);
    expect((await search('rust', '&mode=content')).items).toEqual([]);
  });

  it('finds nothing by meaning without semantic search', async () => {
    const result = await search('rust', '&mode=meaning');
    expect(result.items).toEqual([]);
    expect(result.semantic).toBe(false);
  });
});
