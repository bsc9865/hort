import { describe, expect, it } from 'vitest';
import { NotAFeedError, parseFeed } from './parse.js';

describe('parseFeed (ADR 0094)', () => {
  it('reads RSS 2.0 items, newest first, with relative links resolved', () => {
    const feed = parseFeed(
      `<?xml version="1.0"?><rss version="2.0"><channel><title>Radio News</title>
        <item><title>Old</title><link>/old</link><guid>a1</guid><pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate></item>
        <item><title>New &amp; shiny</title><link>https://example.org/new</link><pubDate>Tue, 02 Dec 2026 10:00:00 GMT</pubDate></item>
        <item><title>No link</title></item>
      </channel></rss>`,
      'https://example.org/feed.xml',
    );
    expect(feed.title).toBe('Radio News');
    expect(feed.entries.map((e) => [e.key, e.url, e.title])).toEqual([
      ['https://example.org/new', 'https://example.org/new', 'New & shiny'],
      ['a1', 'https://example.org/old', 'Old'],
    ]);
  });

  it('reads Atom entries with their alternate link', () => {
    const feed = parseFeed(
      `<feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title>
        <entry><id>tag:x,1</id><title>Hello</title><link rel="self" href="https://x.example/self"/>
          <link href="https://x.example/hello"/><updated>2026-12-01T00:00:00Z</updated></entry>
      </feed>`,
      'https://x.example/atom',
    );
    expect(feed).toEqual({
      title: 'Blog',
      entries: [
        {
          key: 'tag:x,1',
          url: 'https://x.example/hello',
          title: 'Hello',
          published: Date.parse('2026-12-01T00:00:00Z'),
        },
      ],
    });
  });

  it('rejects anything else', () => {
    expect(() => parseFeed('<html><body>hi</body></html>', 'https://x.example/')).toThrow(
      NotAFeedError,
    );
  });
});
