import { exportV1Schema, type ExportBookmark, type ExportV1 } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { csvField, toCsv } from './csv.js';
import { escapeMarkdown, toMarkdown } from './markdown.js';
import { escapeHtml, toNetscapeHtml } from './netscape.js';
import { obsidianTag, safeFileName, toObsidianFiles } from './obsidian.js';
import { toRss } from './rss.js';

const ts = '2026-01-02T03:04:05.000Z';

function bookmark(id: string, overrides: Partial<ExportBookmark> = {}): ExportBookmark {
  return {
    id,
    url: `https://${id}.example/`,
    title: `Title ${id}`,
    description: '',
    note: '',
    type: 'link',
    status: 'active',
    readState: 'unread',
    pinned: false,
    source: 'web',
    openCount: 0,
    lastOpenedAt: null,
    trashedAt: null,
    createdAt: ts,
    updatedAt: ts,
    tags: [],
    collections: [],
    ...overrides,
  };
}

const sample: ExportV1 = {
  format: 'hort-export',
  version: 1,
  exportedAt: ts,
  app: { name: 'Hort', version: '0.0.0' },
  account: { locale: 'en', settings: {} },
  tags: [
    { id: 't1', parentId: null, name: 'dev', color: null, createdAt: ts },
    { id: 't2', parentId: null, name: 'a, b', color: null, createdAt: ts },
  ],
  collections: [
    {
      id: 'c1',
      parentId: null,
      name: 'Work',
      icon: null,
      color: null,
      sortOrder: 0,
      isSmart: false,
      smartQuery: null,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'c2',
      parentId: 'c1',
      name: 'Tools & <Stuff>',
      icon: null,
      color: null,
      sortOrder: 0,
      isSmart: false,
      smartQuery: null,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'c3',
      parentId: null,
      name: 'Empty',
      icon: null,
      color: null,
      sortOrder: 1,
      isSmart: false,
      smartQuery: null,
      createdAt: ts,
      updatedAt: ts,
    },
  ],
  bookmarks: [
    bookmark('one', {
      title: 'Fish & "Chips" <b>',
      description: 'Desc',
      note: 'Line 1\nLine 2',
      tags: [
        { tagId: 't1', origin: 'user', confirmed: true },
        { tagId: 't2', origin: 'user', confirmed: true },
      ],
      collections: [
        { collectionId: 'c2', sortOrder: 0 },
        { collectionId: 'c1', sortOrder: 0 },
      ],
    }),
    bookmark('loose'),
    bookmark('gone', { status: 'trashed', trashedAt: ts }),
    bookmark('formula', {
      title: '=HYPERLINK("http://evil")',
      collections: [{ collectionId: 'c2', sortOrder: 1 }],
    }),
  ],
  dashboard: {
    tabs: [
      {
        id: 'tab',
        name: 'Daily',
        color: null,
        columns: 2,
        sortOrder: 0,
        groups: [
          {
            id: 'g2',
            name: 'Second',
            color: null,
            column: 2,
            sortOrder: 0,
            sortMode: 'manual',
            items: [{ bookmarkId: 'loose', color: null, sortOrder: 0 }],
          },
          {
            id: 'g1',
            name: 'First',
            color: null,
            column: 1,
            sortOrder: 0,
            sortMode: 'manual',
            items: [
              { bookmarkId: 'one', color: 'red', sortOrder: 0 },
              { bookmarkId: 'gone', color: null, sortOrder: 1 },
            ],
          },
        ],
      },
    ],
  },
};

it('the sample is a valid export', () => {
  expect(exportV1Schema.safeParse(sample).success).toBe(true);
});

describe('toNetscapeHtml', () => {
  const html = toNetscapeHtml(sample);

  it('writes a standard header', () => {
    expect(html.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>')).toBe(true);
    expect(html).toContain('charset=UTF-8');
  });

  it('mirrors the collection tree, including empty collections', () => {
    expect(html).toMatch(
      /<H3[^>]*>Work<\/H3>\s*<DL><p>\s*<DT><H3[^>]*>Tools &amp; &lt;Stuff&gt;<\/H3>/,
    );
    expect(html).toMatch(/<H3[^>]*>Empty<\/H3>\s*<DL><p>\s*<\/DL><p>/);
  });

  it('lists a bookmark in every collection it belongs to and loose ones at the top level', () => {
    expect(html.match(/HREF="https:\/\/one\.example\/"/g)).toHaveLength(2);
    expect(html).toMatch(/^ {4}<DT><A HREF="https:\/\/loose\.example\/"/m);
  });

  it('escapes titles and attributes and keeps tags, notes, dates and descriptions', () => {
    expect(html).toContain('>Fish &amp; &quot;Chips&quot; &lt;b&gt;</A>');
    expect(html).toContain('TAGS="dev,a  b"');
    expect(html).toContain('NOTES="Line 1&#10;Line 2"');
    expect(html).toContain(`ADD_DATE="${String(Math.floor(Date.parse(ts) / 1000))}"`);
    expect(html).toContain('<DD>Desc');
  });

  it('leaves out trashed bookmarks', () => {
    expect(html).not.toContain('gone.example');
  });

  it('can use the cockpit structure (tabs → groups → links)', () => {
    const cockpit = toNetscapeHtml(sample, 'cockpit');
    expect(cockpit).toMatch(
      /<H3>Daily<\/H3>[\s\S]*<H3>First<\/H3>[\s\S]*one\.example[\s\S]*<H3>Second<\/H3>[\s\S]*loose\.example/,
    );
    expect(cockpit).not.toContain('gone.example');
    expect(cockpit).not.toContain('formula.example');
  });

  it('leaves catalog bookmarks out of the cockpit structure, like the cockpit itself', () => {
    const withCatalog: ExportV1 = {
      ...sample,
      bookmarks: sample.bookmarks.map((b) => (b.id === 'loose' ? { ...b, status: 'catalog' } : b)),
    };
    expect(toNetscapeHtml(withCatalog, 'cockpit')).not.toContain('loose.example');
    // In the collections structure the catalog bookmark stays (it is not trashed).
    expect(toNetscapeHtml(withCatalog, 'collections')).toContain('loose.example');
  });
});

describe('toCsv', () => {
  const csv = toCsv(sample);
  const lines = csv.replace('﻿', '').trimEnd().split('\r\n');

  it('starts with a BOM and a header, uses CRLF', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines[0]).toBe(
      'url,title,description,note,tags,collections,status,read_state,pinned,source,created_at,updated_at',
    );
  });

  it('quotes fields with commas, quotes and newlines', () => {
    expect(csv).toContain('"Fish & ""Chips"" <b>"');
    expect(csv).toContain('"Line 1\nLine 2"');
    expect(csv).toContain('"dev, a, b"');
    expect(csv).toContain(',Work / Tools & <Stuff>; Work,'); // no special chars: unquoted
  });

  it('defuses spreadsheet formulas', () => {
    expect(csvField('=1+1')).toBe("'=1+1");
    expect(csvField('-2')).toBe("'-2");
    expect(csvField('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });

  it('has one row per non-trashed bookmark', () => {
    expect(lines).toHaveLength(1 + 3);
    expect(csv).not.toContain('gone.example');
  });
});

describe('toMarkdown', () => {
  const md = toMarkdown(sample, { title: 'Export', withoutCollection: 'Loose', tags: 'Tags' });

  it('groups by collection path and keeps loose bookmarks', () => {
    expect(md).toContain('## Work / Tools & \\<Stuff\\>');
    expect(md).toContain('## Loose');
    expect(md).not.toContain('## Empty');
  });

  it('writes escaped links with description, tags and quoted note', () => {
    expect(md).toContain('- [Fish & "Chips" \\<b\\>](<https://one.example/>) – Desc');
    expect(md).toContain('  - Tags: dev, a, b');
    expect(md).toContain('  > Line 1\n  > Line 2');
  });

  it('escapes Markdown syntax', () => {
    expect(escapeMarkdown('*bold* [x](y) #h')).toBe('\\*bold\\* \\[x\\]\\(y\\) \\#h');
  });
});

describe('escapeHtml', () => {
  it('escapes markup and newlines', () => {
    expect(escapeHtml('<a href="x">&\n')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#10;');
  });
});

describe('Obsidian export', () => {
  it('writes one note per bookmark with front matter, folders per collection, highlights', () => {
    const data: ExportV1 = {
      ...sample,
      highlights: [
        {
          bookmarkId: 'one',
          text: 'Second\nline',
          prefix: '',
          suffix: '',
          position: 20,
          color: 'yellow',
          note: 'Why it matters',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          bookmarkId: 'one',
          text: 'First',
          prefix: '',
          suffix: '',
          position: 1,
          color: 'green',
          note: '',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
    };
    const files = toObsidianFiles(data);
    // Trash left out; the folder is the first collection (by sort order, then given order).
    expect(files.map((f) => f.path)).toEqual([
      'Work/Tools & Stuff/Fish & Chips b.md',
      'Title loose.md',
      'Work/Tools & Stuff/=HYPERLINK( http evil ).md',
    ]);
    const one = files[0]?.content ?? '';
    expect(one).toContain('title: "Fish & \\"Chips\\" <b>"');
    expect(one).toContain('tags:\n  - "dev"\n  - "a-b"');
    expect(one).toContain('collections:\n  - "Work / Tools & <Stuff>"\n  - "Work"');
    expect(one).toContain('## Note\n\nLine 1\nLine 2');
    expect(one.indexOf('> First')).toBeLessThan(one.indexOf('> Second\n> line'));
    expect(one).toContain('> Second\n> line\n\nWhy it matters');
  });

  it('makes names safe and unique', () => {
    expect(safeFileName('a/b:c*?.')).toBe('a b c');
    expect(safeFileName('...')).toBe('Untitled');
    expect(safeFileName('x'.repeat(200))).toHaveLength(120);
    expect(obsidianTag('web dev #1')).toBe('web-dev-1');
    const files = toObsidianFiles({
      ...sample,
      bookmarks: [bookmark('a', { title: 'Same' }), bookmark('b', { title: 'same' })],
    });
    expect(files.map((f) => f.path)).toEqual(['Same.md', 'same (2).md']);
  });
});

describe('RSS', () => {
  it('writes a valid RSS 2.0 channel with escaped text', () => {
    const xml = toRss({
      title: 'Work & <Tools>',
      link: 'https://hort.example/library',
      description: 'Bookmarks',
      language: 'en',
      self: 'https://hort.example/api/public/feeds/abc',
      items: [
        {
          title: 'A "quoted" title',
          link: 'https://a.example/?x=1&y=2',
          guid: 'b1',
          pubDate: new Date('2026-01-02T03:04:05Z'),
          description: 'Bad \u0001 char',
          categories: ['dev'],
        },
        { title: '', link: 'https://b.example/', guid: 'b2', pubDate: new Date(0) },
      ],
    });
    expect(xml).toContain('<title>Work &amp; &lt;Tools&gt;</title>');
    expect(xml).toContain('<link>https://a.example/?x=1&amp;y=2</link>');
    expect(xml).toContain('<title>A &quot;quoted&quot; title</title>');
    expect(xml).toContain('<pubDate>Fri, 02 Jan 2026 03:04:05 GMT</pubDate>');
    expect(xml).toContain('<description>Bad  char</description>');
    expect(xml).toContain('<category>dev</category>');
    // Untitled items fall back to the link.
    expect(xml).toContain('<title>https://b.example/</title>');
    expect(xml).toContain('rel="self"');
  });
});

describe('notes and uploads in exports', () => {
  const data: ExportV1 = {
    ...sample,
    bookmarks: [
      bookmark('note', { url: 'hort:note/note', type: 'note', title: 'My note', note: 'Text' }),
      bookmark('pdf', {
        url: 'hort:file/pdf',
        type: 'pdf',
        title: 'Paper',
        file: {
          name: 'paper.pdf',
          mimeType: 'application/pdf',
          size: 3,
          contentHash: 'a'.repeat(64),
        },
      }),
      bookmark('web'),
    ],
  };
  it('keeps them out of the browser HTML, shows them without links in Markdown', () => {
    const html = toNetscapeHtml(data);
    expect(html).not.toContain('hort:');
    expect(html).toContain('https://web.example/');
    const md = toMarkdown(data);
    expect(md).toContain('- **My note**');
    expect(md).not.toContain('](<hort:');
    const [note, pdf] = toObsidianFiles(data);
    expect(note?.content).toContain('type: note');
    expect(note?.content).not.toContain('url:');
    expect(pdf?.content).toContain('File: paper.pdf');
  });
});
