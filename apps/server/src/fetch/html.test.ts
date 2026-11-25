import { describe, expect, it } from 'vitest';
import { decodeHtml, extractMetadata } from './html.js';

const page = 'https://example.org/blog/post';

describe('extractMetadata', () => {
  it('prefers Open Graph over title and meta description', () => {
    const meta = extractMetadata(
      `<html><head>
        <title>Plain title</title>
        <meta name="description" content="Plain description">
        <meta property="og:title" content="OG title">
        <meta property="og:description" content="OG description">
        <meta property="og:image" content="/img/cover.png">
      </head><body></body></html>`,
      page,
    );
    expect(meta).toMatchObject({
      title: 'OG title',
      description: 'OG description',
      imageUrl: 'https://example.org/img/cover.png',
    });
  });

  it('falls back to <title>, meta description and twitter image', () => {
    const meta = extractMetadata(
      `<title>  Hello &amp;\n  World </title>
       <meta name="Description" content="Desc &quot;quoted&quot;">
       <meta name="twitter:image" content="https://cdn.example.org/t.jpg">`,
      page,
    );
    expect(meta).toMatchObject({
      title: 'Hello & World',
      description: 'Desc "quoted"',
      imageUrl: 'https://cdn.example.org/t.jpg',
    });
  });

  it('returns nulls for documents without metadata', () => {
    expect(extractMetadata('<html><body>text</body></html>', page)).toMatchObject({
      title: null,
      description: null,
      imageUrl: null,
    });
  });

  it('ranks icons and always offers /favicon.ico last', () => {
    const { icons } = extractMetadata(
      `<link rel="icon" href="/16.png" sizes="16x16">
       <link rel="apple-touch-icon" href="/apple.png" sizes="180x180">
       <link rel="icon" href="/64.png" sizes="64x64">
       <link rel="shortcut icon" href="/legacy.ico">
       <link rel="icon" href="/logo.svg" type="image/svg+xml">`,
      page,
    );
    expect(icons.map((i) => new URL(i.url).pathname)).toEqual([
      '/logo.svg',
      '/64.png',
      '/apple.png',
      '/legacy.ico',
      '/16.png',
      '/favicon.ico',
    ]);
  });

  it('resolves URLs against <base href>', () => {
    const meta = extractMetadata(
      '<base href="https://static.example.org/assets/"><meta property="og:image" content="cover.jpg"><link rel="icon" href="fav.png">',
      page,
    );
    expect(meta.imageUrl).toBe('https://static.example.org/assets/cover.jpg');
    expect(meta.icons[0]?.url).toBe('https://static.example.org/assets/fav.png');
  });

  it('ignores non-http URLs', () => {
    const meta = extractMetadata(
      '<meta property="og:image" content="javascript:alert(1)"><link rel="icon" href="data:image/png;base64,AAAA">',
      page,
    );
    expect(meta.imageUrl).toBeNull();
    expect(meta.icons).toHaveLength(1); // only the /favicon.ico fallback
  });

  it('copes with broken markup and stops at <body>', () => {
    const meta = extractMetadata(
      '<head><title>Broken <b>title</title><meta property=og:title content=Unquoted></head><body><title>Not this</title>',
      page,
    );
    expect(meta.title).toBe('Unquoted');
  });

  it('truncates very long values', () => {
    const meta = extractMetadata(`<title>${'a'.repeat(600)}</title>`, page);
    expect(meta.title).toHaveLength(500);
    expect(meta.title?.endsWith('…')).toBe(true);
  });
});

describe('decodeHtml', () => {
  const latin1 = Buffer.from('<title>Gr\xfc\xdfe</title>', 'latin1');

  it('uses the charset from the Content-Type header', () => {
    expect(decodeHtml(latin1, 'text/html; charset=ISO-8859-1')).toBe('<title>Grüße</title>');
  });

  it('uses the charset from a meta tag', () => {
    const body = Buffer.concat([Buffer.from('<meta charset="windows-1252">'), latin1]);
    expect(decodeHtml(body, 'text/html')).toContain('Grüße');
    const httpEquiv = Buffer.concat([
      Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1">'),
      latin1,
    ]);
    expect(decodeHtml(httpEquiv, undefined)).toContain('Grüße');
  });

  it('defaults to UTF-8 and survives unknown labels', () => {
    const utf8 = Buffer.from('<title>Grüße</title>');
    expect(decodeHtml(utf8, undefined)).toBe('<title>Grüße</title>');
    expect(decodeHtml(utf8, 'text/html; charset=bogus-charset')).toBe('<title>Grüße</title>');
  });
});
