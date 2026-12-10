import { describe, expect, it } from 'vitest';
import { hostname, siteLetter, toHttpUrl, withScheme } from './url.js';

describe('withScheme', () => {
  it.each([
    ['example.org', 'https://example.org'],
    ['  example.org/page ', 'https://example.org/page'],
    ['http://example.org', 'http://example.org'],
    ['mailto:a@b.de', 'mailto:a@b.de'],
    ['', ''],
  ])('%j → %j', (input, expected) => {
    expect(withScheme(input)).toBe(expected);
  });
});

describe('toHttpUrl', () => {
  it.each([
    ['example.org', 'https://example.org'],
    ['https://example.org/a?b=1', 'https://example.org/a?b=1'],
    ['http://127.0.0.1:8080/x', 'http://127.0.0.1:8080/x'],
  ])('%s is a URL', (input, expected) => {
    expect(toHttpUrl(input)).toBe(expected);
  });

  it.each(['hello', 'javascript:alert(1)', 'mailto:a@b.de', 'https://'])('%s is not', (input) => {
    expect(toHttpUrl(input)).toBeNull();
  });
});

describe('hostname', () => {
  it('strips www.', () => {
    expect(hostname('https://www.example.org/a')).toBe('example.org');
  });
});

describe('siteLetter', () => {
  it('takes the name of the site, not a subdomain', () => {
    expect(siteLetter('https://dict.leo.org/x')).toBe('L');
    expect(siteLetter('https://de.wikipedia.org/')).toBe('W');
    expect(siteLetter('https://www.bbc.co.uk/news')).toBe('B');
    expect(siteLetter('https://github.com/')).toBe('G');
    expect(siteLetter('http://localhost:3000/')).toBe('L');
    expect(siteLetter('http://192.168.1.5/')).toBe('1');
  });
});
