import { describe, expect, it } from 'vitest';
import {
  InvalidImportFileError,
  parseNetscapeBookmarks,
  parseTags,
  parseTimestamp,
} from './netscape.js';

const header = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>`;

const chrome = `${header}
<DL><p>
    <DT><H3 ADD_DATE="1700000000" LAST_MODIFIED="1700000001" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://example.org/" ADD_DATE="1700000100" ICON="data:image/png;base64,iVBORw0KGgo=">Example &amp; Co</A>
        <DT><H3 ADD_DATE="1700000000">Dev</H3>
        <DL><p>
            <DT><A HREF="https://developer.mozilla.org/">MDN</A>
        </DL><p>
        <DT><H3>Empty</H3>
        <DL><p>
        </DL><p>
    </DL><p>
    <DT><A HREF="javascript:alert(1)">Bookmarklet</A>
    <DT><A HREF="place:sort=8">Firefox smart folder</A>
    <DT><A HREF="not a url">Broken</A>
</DL><p>`;

describe('parseNetscapeBookmarks – Chrome/Firefox style', () => {
  const result = parseNetscapeBookmarks(chrome);

  it('reads bookmarks with folder paths, titles and dates', () => {
    expect(result.bookmarks.map((b) => [b.url, b.title, b.folderPath])).toEqual([
      ['https://example.org/', 'Example & Co', ['Bookmarks bar']],
      // The bookmarks bar is unwrapped: its folders become top-level collections.
      ['https://developer.mozilla.org/', 'MDN', ['Dev']],
    ]);
    expect(result.bookmarks[0]?.addedAt?.toISOString()).toBe('2023-11-14T22:15:00.000Z');
    expect(result.bookmarks[1]?.addedAt).toBeNull();
  });

  it('keeps embedded favicons', () => {
    expect(result.bookmarks[0]?.iconDataUrl).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  it('lists all folders including empty ones', () => {
    expect(result.folders).toEqual([['Bookmarks bar'], ['Dev'], ['Empty']]);
  });

  it('drops the bookmarks bar itself when nothing lies loose in it', () => {
    const onlyFolders = `${header}
<DL><p>
    <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Lesezeichenleiste</H3>
    <DL><p>
        <DT><H3>Nachrichten</H3>
        <DL><p>
            <DT><A HREF="https://www.tagesschau.de/">Tagesschau</A>
            <DT><H3>Wetter</H3>
            <DL><p>
                <DT><A HREF="https://www.dwd.de/">DWD</A>
            </DL><p>
        </DL><p>
    </DL><p>
    <DT><H3>Weitere Lesezeichen</H3>
    <DL><p>
        <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Not the bar</H3>
        <DL><p>
            <DT><A HREF="https://example.org/">Example</A>
        </DL><p>
    </DL><p>
</DL><p>`;
    const parsed = parseNetscapeBookmarks(onlyFolders);
    expect(parsed.folders).toEqual([
      ['Nachrichten'],
      ['Nachrichten', 'Wetter'],
      ['Weitere Lesezeichen'],
      ['Weitere Lesezeichen', 'Not the bar'],
    ]);
    expect(parsed.bookmarks.map((b) => b.folderPath)).toEqual([
      ['Nachrichten'],
      ['Nachrichten', 'Wetter'],
      ['Weitere Lesezeichen', 'Not the bar'],
    ]);
  });

  it('skips non-web addresses with a reason', () => {
    expect(result.skipped).toEqual([
      { reason: 'unsupported_scheme', title: 'Bookmarklet' },
      { reason: 'unsupported_scheme', title: 'Firefox smart folder' },
      { reason: 'invalid_url', title: 'Broken' },
    ]);
  });
});

describe('parseNetscapeBookmarks – service exports', () => {
  it('reads Pinboard/Raindrop tags and <DD> descriptions', () => {
    const { bookmarks } = parseNetscapeBookmarks(`${header}
<DL><p>
<DT><A HREF="https://a.example/" ADD_DATE="1600000000" PRIVATE="1" TAGS="rust,cli tools,Rust">A</A>
<DD>First line
second line &lt;b&gt;
<DT><A HREF="https://b.example/">B</A>
<DT><H3>Folder</H3>
<DD>Folder description – must not end up on B
<DL><p></DL><p>
</DL>`);
    expect(bookmarks[0]).toMatchObject({
      tags: ['rust', 'cli tools'],
      description: 'First line second line <b>',
    });
    expect(bookmarks[1]?.description).toBe('');
  });

  it('reads Bookmark Ninja notes, multi-word tags and tab/group folders', () => {
    const { bookmarks, folders } = parseNetscapeBookmarks(`${header}
<DL><p>
    <DT><H3>Work</H3>
    <DL><p>
        <DT><H3>Daily tools</H3>
        <DL><p>
            <DT><A HREF="https://mail.example/" ADD_DATE="1364586050" TAGS="mail client, daily" NOTES="Use the &quot;new&quot; UI">Mail</A>
        </DL><p>
    </DL><p>
</DL><p>`);
    expect(bookmarks[0]).toMatchObject({
      folderPath: ['Work', 'Daily tools'],
      tags: ['mail client', 'daily'],
      note: 'Use the "new" UI',
    });
    expect(folders).toEqual([['Work'], ['Work', 'Daily tools']]);
  });

  it('copes with Safari exports without dates and lowercase tags', () => {
    const { bookmarks } = parseNetscapeBookmarks(`<html><body><dl>
      <dt><h3 folded>Favorites</h3><dl><dt><a href="https://apple.example/">Apple</a></dl></dl></body></html>`);
    expect(bookmarks).toMatchObject([
      { url: 'https://apple.example/', folderPath: ['Favorites'], addedAt: null },
    ]);
  });

  it('uses "Untitled" for nameless folders and clips long values', () => {
    const { bookmarks } = parseNetscapeBookmarks(
      `<DL><DT><H3></H3><DL><DT><A HREF="https://x.example/">${'t'.repeat(800)}</A></DL></DL>`,
    );
    expect(bookmarks[0]?.folderPath).toEqual(['Untitled']);
    expect(bookmarks[0]?.title).toHaveLength(500);
  });

  it('ignores oversized or non-image icons', () => {
    const { bookmarks } = parseNetscapeBookmarks(
      `<DL><DT><A HREF="https://x.example/" ICON="data:text/html;base64,PHNjcmlwdD4=">X</A>
       <DT><A HREF="https://y.example/" ICON="data:image/png;base64,${'A'.repeat(100_000)}">Y</A></DL>`,
    );
    expect(bookmarks.map((b) => b.iconDataUrl)).toEqual([null, null]);
  });
});

describe('invalid files', () => {
  it.each(['', '<html><body>Hello</body></html>', '{"bookmarks": []}', '<DL></DL>'])(
    'rejects %j',
    (input) => {
      expect(() => parseNetscapeBookmarks(input)).toThrow(InvalidImportFileError);
    },
  );
});

describe('parseTags', () => {
  it('splits on commas, trims, drops empties and case-insensitive duplicates', () => {
    expect(parseTags(' a b , c,, A B ,d ')).toEqual(['a b', 'c', 'd']);
    expect(parseTags(undefined)).toEqual([]);
  });
});

describe('parseTimestamp', () => {
  it.each([
    ['1700000000', '2023-11-14T22:13:20.000Z'],
    ['1700000000000', '2023-11-14T22:13:20.000Z'],
    ['1700000000000000', '2023-11-14T22:13:20.000Z'],
  ])('%s', (input, iso) => {
    expect(parseTimestamp(input)?.toISOString()).toBe(iso);
  });

  it.each([undefined, '', 'abc', '0', '99999999999999999999'])('rejects %j', (input) => {
    expect(parseTimestamp(input)).toBeNull();
  });
});
