import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv.js';
import { parseImportFile, type DetectedImport } from './detect.js';
import { InvalidImportFileError, type ParsedImport } from './netscape.js';
import { readZip, ZIP_MAX_TOTAL_BYTES } from './zip.js';

const decode = (data: Buffer) => data.toString('utf8');
const detect = (text: string | Buffer) =>
  parseImportFile(typeof text === 'string' ? Buffer.from(text) : text, decode);
const parsed = (result: DetectedImport): ParsedImport => {
  if (result.format === 'hort') throw new Error('unexpected Hort export');
  return result.parsed;
};

/** Minimal ZIP writer for the tests (local headers + central directory). */
function makeZip(files: { name: string; data: string | Buffer; store?: boolean; size?: number }[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
    const body = file.store ? data : deflateRawSync(data);
    const name = Buffer.from(file.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(file.store ? 0 : 8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(file.size ?? data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(file.store ? 0 : 8, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(file.size ?? data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

describe('CSV', () => {
  it('handles quotes, commas, line breaks, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","multi\nline"\n\n1,,3')).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'multi\nline'],
      ['1', '', '3'],
    ]);
  });
});

describe('ZIP', () => {
  it('reads stored and deflated files and skips directories', () => {
    const zip = makeZip([
      { name: 'dir/', data: '', store: true },
      { name: 'dir/a.txt', data: 'stored', store: true },
      { name: 'b.txt', data: 'deflated '.repeat(100) },
    ]);
    expect(readZip(zip).map((e) => [e.name, e.data.toString().slice(0, 9)])).toEqual([
      ['dir/a.txt', 'stored'],
      ['b.txt', 'deflated '],
    ]);
  });

  it('refuses archives that lie about their size or are too large', () => {
    const bomb = makeZip([{ name: 'a.csv', data: 'x'.repeat(100_000), size: 10 }]);
    expect(() => readZip(bomb)).toThrow(InvalidImportFileError);
    const huge = makeZip([{ name: 'a.csv', data: 'x', size: ZIP_MAX_TOTAL_BYTES + 1 }]);
    expect(() => readZip(huge)).toThrow(/too large/);
    expect(() => readZip(Buffer.from('PK\u0003\u0004 broken'))).toThrow(InvalidImportFileError);
  });
});

describe('import formats', () => {
  it("Hort's own CSV export: tags, several collections, read state, favorite, formula guard", () => {
    const result = detect(
      [
        '\uFEFFurl,title,description,note,tags,collections,status,read_state,pinned,source,created_at,updated_at',
        'https://example.org/a,Alpha,Desc,"=1+1 is a note","rust, books",Dev / Rust; Reading,active,read,true,import,2023-04-01T10:00:00.000Z,2023-04-02T10:00:00.000Z',
        "https://example.org/b,'=SUM(A1),,,,,active,unread,false,api,,",
      ].join('\r\n'),
    );
    expect(result.format).toBe('csv');
    const { bookmarks, folders } = parsed(result);
    expect(bookmarks).toHaveLength(3);
    expect(bookmarks[0]).toMatchObject({
      url: 'https://example.org/a',
      title: 'Alpha',
      description: 'Desc',
      tags: ['rust', 'books'],
      folderPath: ['Dev', 'Rust'],
      readState: 'read',
      pinned: true,
    });
    expect(bookmarks[1]).toMatchObject({ url: 'https://example.org/a', folderPath: ['Reading'] });
    expect(bookmarks[2]).toMatchObject({ title: '=SUM(A1)', folderPath: [], pinned: false });
    expect(folders).toEqual(expect.arrayContaining([['Dev', 'Rust'], ['Reading']]));
  });

  it('a plain CSV table with a url column', () => {
    const result = detect('url,title\nhttps://example.org/x,Example\n');
    expect(result.format).toBe('csv');
    expect(parsed(result).bookmarks[0]).toMatchObject({
      url: 'https://example.org/x',
      title: 'Example',
    });
  });

  it('a CSV table without a url column names its problem', () => {
    expect(() => detect('link,name\nhttps://example.org/x,Example\n')).toThrow(
      expect.objectContaining({ reason: 'unknown_csv' }),
    );
  });

  it('Raindrop.io CSV: collections, tags, notes with highlights, favorites', () => {
    const result = detect(
      [
        'id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite',
        '1,Rust Book,My note,The book,https://doc.rust-lang.org/book/,Dev/Rust,"rust, books",2023-04-01T10:00:00.000Z,,"Highlight: ownership",true',
        '2,Inbox item,,,https://example.org/,Unsorted,,2023-04-02T10:00:00.000Z,,,false',
        '3,Bookmarklet,,,javascript:alert(1),Dev,,,,,false',
      ].join('\n'),
    );
    expect(result.format).toBe('raindrop');
    const { bookmarks, skipped, folders } = parsed(result);
    expect(bookmarks[0]).toMatchObject({
      url: 'https://doc.rust-lang.org/book/',
      title: 'Rust Book',
      description: 'The book',
      tags: ['rust', 'books'],
      folderPath: ['Dev', 'Rust'],
      pinned: true,
      readState: null,
      addedAt: new Date('2023-04-01T10:00:00.000Z'),
    });
    expect(bookmarks[0]?.note).toBe('My note\n\n## Highlights\n\n> Highlight: ownership');
    expect(bookmarks[1]).toMatchObject({ folderPath: [], pinned: false });
    expect(skipped).toEqual([{ reason: 'unsupported_scheme', title: 'Bookmarklet' }]);
    expect(folders).toEqual([['Dev', 'Rust']]);
  });

  it('Instapaper CSV: folders, archive = read, starred = pinned, JSON tags', () => {
    const { format, ...rest } = detect(
      [
        'URL,Title,Selection,Folder,Timestamp,Tags',
        'https://a.example/,A,Quote,Unread,1700000000,"[""x"",""y""]"',
        'https://b.example/,B,,Archive,1700000001,[]',
        'https://c.example/,C,,Starred,1700000002,',
        'https://d.example/,D,,Recipes,1700000003,',
      ].join('\n'),
    );
    expect(format).toBe('instapaper');
    const { bookmarks } = parsed({ format, ...rest } as DetectedImport);
    expect(bookmarks.map((b) => [b.title, b.readState, b.pinned, b.folderPath, b.tags])).toEqual([
      ['A', null, false, [], ['x', 'y']],
      ['B', 'read', false, [], []],
      ['C', null, true, [], []],
      ['D', null, false, ['Recipes'], []],
    ]);
    expect(bookmarks[0]?.addedAt).toEqual(new Date(1_700_000_000_000));
    expect(bookmarks[0]?.description).toBe('Quote');
  });

  it('Pocket: CSV inside the ZIP export and the classic HTML', () => {
    const csv = [
      'title,url,time_added,cursor,tags,status',
      'Read later,https://a.example/,1600000000,x,funk|radio,unread',
      'Done,https://b.example/,1600000001,y,,archive',
    ].join('\n');
    const zip = detect(
      makeZip([
        { name: 'part_000000.csv', data: csv },
        { name: '.DS_Store', data: 'x' },
      ]),
    );
    expect(zip.format).toBe('pocket');
    expect(parsed(zip).bookmarks.map((b) => [b.title, b.tags, b.readState])).toEqual([
      ['Read later', ['funk', 'radio'], null],
      ['Done', [], 'read'],
    ]);

    const html = detect(`<!DOCTYPE html><html><body><h1>Unread</h1><ul>
      <li><a href="https://a.example/" time_added="1600000000" tags="x,y">Article &amp; more</a></li></ul>
      <h1>Read Archive</h1><ul><li><a href="https://b.example/" time_added="1600000001" tags="">Old</a></li></ul></body></html>`);
    expect(html.format).toBe('pocket');
    expect(parsed(html).bookmarks.map((b) => [b.title, b.tags, b.readState])).toEqual([
      ['Article & more', ['x', 'y'], null],
      ['Old', [], 'read'],
    ]);
  });

  it('Pinboard JSON', () => {
    const result = detect(
      JSON.stringify([
        {
          href: 'https://pinboard.in/',
          description: 'Pinboard',
          extended: 'Bookmarking for introverts',
          meta: 'x',
          hash: 'y',
          time: '2020-01-02T03:04:05Z',
          shared: 'no',
          toread: 'yes',
          tags: 'tools  bookmarks',
        },
      ]),
    );
    expect(result.format).toBe('pinboard');
    expect(parsed(result).bookmarks[0]).toMatchObject({
      title: 'Pinboard',
      description: 'Bookmarking for introverts',
      tags: ['tools', 'bookmarks'],
      addedAt: new Date('2020-01-02T03:04:05Z'),
    });
  });

  it('Linkwarden JSON backup: nested collections, tags, pinned links, empty collections', () => {
    const result = detect(
      JSON.stringify({
        id: 1,
        username: 'ada',
        collections: [
          { id: 2, name: 'Child', parentId: 1, links: [] },
          {
            id: 1,
            name: 'Parent',
            parentId: null,
            links: [
              {
                name: 'Linkwarden',
                url: 'https://linkwarden.app/',
                description: 'Self-hosted',
                tags: [{ id: 9, name: 'selfhost' }],
                createdAt: '2024-05-01T00:00:00.000Z',
                pinnedBy: [{ id: 1 }],
              },
            ],
          },
        ],
      }),
    );
    expect(result.format).toBe('linkwarden');
    const { bookmarks, folders } = parsed(result);
    expect(folders).toEqual([['Parent', 'Child'], ['Parent']]);
    expect(bookmarks[0]).toMatchObject({
      folderPath: ['Parent'],
      tags: ['selfhost'],
      pinned: true,
      description: 'Self-hosted',
    });
  });

  it('Karakeep JSON: links kept, text notes counted as skipped', () => {
    const result = detect(
      JSON.stringify({
        bookmarks: [
          {
            createdAt: 1710000000,
            title: 'Karakeep',
            tags: ['ai', 'selfhost'],
            content: { type: 'link', url: 'https://karakeep.app/' },
            note: 'Try it',
            archived: true,
            favourited: true,
          },
          {
            createdAt: 1710000001,
            title: null,
            tags: [],
            content: { type: 'text', text: 'Just a thought' },
            note: null,
          },
        ],
      }),
    );
    expect(result.format).toBe('karakeep');
    const { bookmarks, skipped } = parsed(result);
    expect(bookmarks[0]).toMatchObject({
      title: 'Karakeep',
      note: 'Try it',
      tags: ['ai', 'selfhost'],
      readState: 'read',
      pinned: true,
      addedAt: new Date(1_710_000_000_000),
    });
    expect(skipped).toEqual([{ reason: 'no_url', title: 'Just a thought' }]);
  });

  it('Omnivore ZIP: metadata files, labels, state, highlights into the note', () => {
    const metadata = [
      {
        id: 'a',
        slug: 'great-article',
        title: 'Great article',
        description: 'About things',
        url: 'https://omnivore.example/a',
        state: 'Archived',
        readingProgress: 40,
        labels: ['newsletter'],
        savedAt: '2024-02-01T00:00:00.000Z',
      },
      {
        id: 'b',
        slug: 'half-read',
        title: 'Half read',
        url: 'https://omnivore.example/b',
        state: 'Succeeded',
        readingProgress: 50,
        labels: [],
        savedAt: '2024-02-02T00:00:00.000Z',
      },
    ];
    const result = detect(
      makeZip([
        { name: 'metadata_0_to_2.json', data: JSON.stringify(metadata) },
        { name: 'highlights/great-article.md', data: 'Important sentence' },
        { name: 'content/great-article.html', data: '<p>ignored</p>' },
      ]),
    );
    expect(result.format).toBe('omnivore');
    const { bookmarks } = parsed(result);
    expect(bookmarks.map((b) => [b.title, b.readState, b.tags])).toEqual([
      ['Great article', 'read', ['newsletter']],
      ['Half read', 'reading', []],
    ]);
    expect(bookmarks[0]?.note).toBe('## Highlights\n\n> Important sentence');
  });

  it('still reads Netscape HTML and Hort exports, also from a ZIP with one file', () => {
    const netscape =
      '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="https://a.example/">A</A></DL>';
    expect(detect(netscape).format).toBe('netscape');
    expect(detect(makeZip([{ name: 'bookmarks.html', data: netscape }])).format).toBe('netscape');
    // Recognized as a Hort export (and then validated as one).
    expect(() => detect(JSON.stringify({ format: 'hort-export', version: 1 }))).toThrow(
      /Invalid Hort export/,
    );
  });

  it('explains unknown and broken files', () => {
    expect(() => detect('{"something":"else"}')).toThrow(/Unknown JSON format/);
    expect(() => detect('[{"href":1,"description":"x"}]')).toThrow(/expected structure/);
    expect(() => detect('{not json')).toThrow(/Not valid JSON/);
    expect(() => detect('just,a,csv\n1,2,3')).toThrow(InvalidImportFileError);
    expect(() => detect(makeZip([{ name: 'a.txt', data: 'x' }]))).toThrow(/no supported export/);
  });
});

describe('social exports (ADR 0068)', () => {
  it('reads bookmarks and likes from an X archive', () => {
    const result = detect(
      makeZip([
        {
          name: 'twitter-2026/data/bookmarks.js',
          data: 'window.YTD.bookmark.part0 = [{"bookmark":{"tweetId":"111"}},{"bookmark":{"tweetId":"x"}}]',
        },
        {
          name: 'twitter-2026/data/like.js',
          data: 'window.YTD.like.part0 = [{"like":{"tweetId":"222","fullText":"A  good\\nthread"}}]',
        },
        { name: 'twitter-2026/data/account.js', data: 'window.YTD.account.part0 = []' },
      ]),
    );
    expect(result.format).toBe('twitter');
    expect(parsed(result).bookmarks.map((b) => [b.url, b.title, b.folderPath.join(' / ')])).toEqual(
      [
        ['https://x.com/i/web/status/111', 'X post 111', 'X / Bookmarks'],
        ['https://x.com/i/web/status/222', 'A good thread', 'X / Likes'],
      ],
    );
  });

  it('reads saved posts and comments from a Reddit export', () => {
    const result = detect(
      makeZip([
        {
          name: 'saved_posts.csv',
          data: 'id,permalink\nabc,https://www.reddit.com/r/rust/comments/abc/async_in_practice/\n',
        },
        { name: 'saved_comments.csv', data: 'id,permalink\nxyz,/r/go/comments/def/why_go/xyz/\n' },
        { name: 'comments.csv', data: 'id,body\n1,hi\n' },
      ]),
    );
    expect(result.format).toBe('reddit');
    expect(parsed(result).bookmarks.map((b) => [b.url, b.title, b.folderPath.join(' / ')])).toEqual(
      [
        [
          'https://www.reddit.com/r/rust/comments/abc/async_in_practice/',
          'async in practice',
          'Reddit / Saved posts',
        ],
        [
          'https://www.reddit.com/r/go/comments/def/why_go/xyz/',
          'why go',
          'Reddit / Saved comments',
        ],
      ],
    );
  });

  it('reads YouTube playlists from Google Takeout, also with the older header block', () => {
    const result = detect(
      makeZip([
        {
          name: 'Takeout/YouTube and YouTube Music/playlists/Watch later-videos.csv',
          data: 'Video ID,Playlist Video Creation Timestamp\ndQw4w9WgXcQ,2025-03-01T10:00:00+00:00\n',
        },
        {
          name: 'Takeout/YouTube and YouTube Music/playlists/Cooking.csv',
          data: 'Playlist ID,Title\nPL1,Cooking\n\nVideo Id,Time Added\nabcdefghijk,2024-01-02 03:04:05 UTC\n',
        },
      ]),
    );
    expect(result.format).toBe('youtube');
    expect(parsed(result).bookmarks.map((b) => [b.url, b.folderPath.join(' / ')])).toEqual([
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube / Watch later'],
      ['https://www.youtube.com/watch?v=abcdefghijk', 'YouTube / Cooking'],
    ]);
    expect(parsed(result).bookmarks[0]?.addedAt?.toISOString()).toBe('2025-03-01T10:00:00.000Z');
  });
});

describe('Hacker News favorites', () => {
  it('parses a favorites page with external and text posts', async () => {
    const { parseHackerNewsFavorites, hackerNewsImport } = await import('./formats/social.js');
    const page = `<table><tr class='athing submission' id='101'><td class="title"><span class="titleline"><a href="https://blog.example/post">A &amp; B</a><span class="sitebit"> (blog.example)</span></span></td></tr>
      <tr class='athing submission' id='102'><td><span class="titleline"><a href="item?id=102">Ask HN: What&#x27;s new?</a></span></td></tr></table>
      <a href="favorites?id=pg&amp;p=2" class='morelink' rel="next">More</a>`;
    const parsed = parseHackerNewsFavorites(page);
    expect(parsed).toEqual({
      items: [
        { url: 'https://blog.example/post', title: 'A & B' },
        { url: 'https://news.ycombinator.com/item?id=102', title: "Ask HN: What's new?" },
      ],
      hasMore: true,
    });
    expect(hackerNewsImport(parsed.items).bookmarks[0]?.folderPath).toEqual(['Hacker News']);
    expect(() => hackerNewsImport([])).toThrow(InvalidImportFileError);
  });
});
