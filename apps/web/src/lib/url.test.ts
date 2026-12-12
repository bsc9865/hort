import { describe, expect, it } from 'vitest';
import { hostname, toHttpUrl, withScheme } from './url.js';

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
