import { describe, expect, it } from 'vitest';
import {
  ACQUISITION_TYPE,
  bookEntry,
  NAVIGATION_TYPE,
  navigationEntry,
  toOpdsFeed,
  toOpenSearch,
} from './feed.js';

const ROOT = 'https://hort.example/opds';
const updated = new Date('2026-12-13T10:00:00Z');

describe('OPDS feeds', () => {
  it('builds a navigation feed with absolute links', () => {
    const xml = toOpdsFeed({
      id: 'urn:hort:opds',
      title: 'Hort',
      updated,
      kind: 'navigation',
      root: ROOT,
      self: '',
      entries: [
        navigationEntry(
          ROOT,
          { id: 'urn:x', title: 'Newest', summary: 'Hint', path: '/recent', updated },
          'acquisition',
        ),
      ],
    });
    expect(xml).toContain(`<link rel="self" href="${ROOT}" type="${NAVIGATION_TYPE}"/>`);
    expect(xml).toContain(
      `<link rel="subsection" href="${ROOT}/recent" type="${ACQUISITION_TYPE}"/>`,
    );
    expect(xml).toContain(`href="${ROOT}/search.xml" type="application/opensearchdescription+xml"`);
    expect(xml).toContain('<updated>2026-12-13T10:00:00.000Z</updated>');
    expect(xml.match(/<entry>/g)).toHaveLength(1);
  });

  it('escapes text and offers the EPUB, the original and paging', () => {
    const xml = toOpdsFeed({
      id: 'urn:hort:opds:recent',
      title: 'Newest',
      updated,
      kind: 'acquisition',
      root: ROOT,
      self: '/search?q=a&b',
      next: '/search?q=a%26b&page=2',
      entries: [
        bookEntry(ROOT, {
          id: 'urn:hort:bookmark:1',
          title: 'Tom & Jerry <3',
          summary: 'Quotes "here"\u0001',
          author: 'example.org',
          updated,
          path: '/bookmarks/1/epub',
          url: 'https://example.org/?a=1&b=2',
        }),
      ],
    });
    expect(xml).toContain('<title>Tom &amp; Jerry &lt;3</title>');
    expect(xml).toContain('<summary type="text">Quotes &quot;here&quot;</summary>');
    expect(xml).toContain('<author><name>example.org</name></author>');
    expect(xml).toContain(
      `<link rel="http://opds-spec.org/acquisition" href="${ROOT}/bookmarks/1/epub" type="application/epub+zip"/>`,
    );
    expect(xml).toContain(
      '<link rel="alternate" href="https://example.org/?a=1&amp;b=2" type="text/html"/>',
    );
    expect(xml).toContain(`<link rel="self" href="${ROOT}/search?q=a&amp;b"`);
    expect(xml).toContain(`<link rel="next" href="${ROOT}/search?q=a%26b&amp;page=2"`);
    expect(xml).not.toContain('rel="previous"');
  });

  it('describes the search for OpenSearch', () => {
    const xml = toOpenSearch(ROOT, 'Hort');
    expect(xml).toContain(
      `<Url type="${ACQUISITION_TYPE}" template="${ROOT}/search?q={searchTerms}"/>`,
    );
  });
});
