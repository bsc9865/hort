import { describe, expect, it } from 'vitest';
import { httpUrlSchema, normalizeUrl } from './url.js';

describe('normalizeUrl', () => {
  it.each([
    ['https://example.org', 'https://example.org/'],
    ['http://example.org/', 'https://example.org/'],
    ['https://WWW.Example.ORG/Path', 'https://example.org/Path'],
    ['https://example.org:443/a', 'https://example.org/a'],
    ['http://example.org:80/a', 'https://example.org/a'],
    ['https://example.org:8443/a', 'https://example.org:8443/a'],
    ['https://example.org/a/', 'https://example.org/a'],
    ['https://example.org/a//', 'https://example.org/a'],
    ['https://example.org/a#section', 'https://example.org/a'],
    ['https://user:pw@example.org/a', 'https://example.org/a'],
    ['https://example.org/?b=2&a=1', 'https://example.org/?a=1&b=2'],
    ['https://example.org/?a=2&a=1', 'https://example.org/?a=1&a=2'],
    ['https://example.org/p?utm_source=x&id=7&fbclid=y&UTM_Medium=z', 'https://example.org/p?id=7'],
    ['https://example.org/p?utm_source=x', 'https://example.org/p'],
    ['https://example.org./a', 'https://example.org/a'],
    ['https://bücher.example/', 'https://xn--bcher-kva.example/'],
    ['  https://example.org/a  ', 'https://example.org/a'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeUrl(input)).toBe(expected);
  });

  it('keeps meaningful differences', () => {
    expect(normalizeUrl('https://example.org/a')).not.toBe(normalizeUrl('https://example.org/A'));
    expect(normalizeUrl('https://example.org/?id=1')).not.toBe(
      normalizeUrl('https://example.org/?id=2'),
    );
    expect(normalizeUrl('https://blog.example.org/')).not.toBe(
      normalizeUrl('https://example.org/'),
    );
  });
});

describe('httpUrlSchema', () => {
  it.each(['https://example.org', 'http://localhost:3000/x', ' https://example.org/a?b#c '])(
    'accepts %s',
    (url) => {
      expect(httpUrlSchema.safeParse(url).success).toBe(true);
    },
  );

  it.each(['example.org', 'ftp://example.org', 'javascript:alert(1)', 'file:///etc/passwd', ''])(
    'rejects %s',
    (url) => {
      expect(httpUrlSchema.safeParse(url).success).toBe(false);
    },
  );

  it('rejects overly long URLs', () => {
    expect(httpUrlSchema.safeParse(`https://example.org/${'a'.repeat(2048)}`).success).toBe(false);
  });
});
