import { describe, expect, it } from 'vitest';
import { resolveLocale } from './index.js';

describe('resolveLocale', () => {
  it.each([
    [undefined, 'en'],
    ['', 'en'],
    ['de-DE,de;q=0.9,en;q=0.8', 'de'],
    ['fr-FR,fr;q=0.9,de;q=0.5,en;q=0.4', 'de'],
    ['en-US,de;q=0.9', 'en'],
    ['de;q=0.5,en;q=0.9', 'en'],
    ['fr,es', 'en'],
    ['de;q=0', 'en'],
    ['DE-at', 'de'],
  ])('%j → %s', (header, expected) => {
    expect(resolveLocale(header)).toBe(expected);
  });
});
