import { describe, expect, it } from 'vitest';
import { looksLikeHortExport, parseHortExport } from './hort-json.js';
import { InvalidImportFileError } from './netscape.js';

const minimal = {
  format: 'hort-export',
  version: 1,
  exportedAt: '2026-01-01T00:00:00.000Z',
  app: { name: 'Hort', version: '0.0.0' },
  account: { locale: 'de', settings: {} },
  tags: [],
  collections: [],
  bookmarks: [],
  dashboard: { tabs: [] },
};

describe('parseHortExport', () => {
  it('accepts a valid version 1 file and ignores unknown fields', () => {
    const data = parseHortExport(JSON.stringify({ ...minimal, futureField: true }));
    expect(data.account.locale).toBe('de');
  });

  it.each([
    ['not json', '{oops'],
    ['another JSON file', JSON.stringify({ bookmarks: [] })],
    ['a newer version', JSON.stringify({ ...minimal, version: 99 })],
    ['invalid content', JSON.stringify({ ...minimal, bookmarks: [{ id: 'x' }] })],
  ])('rejects %s', (_label, text) => {
    expect(() => parseHortExport(text)).toThrow(InvalidImportFileError);
  });
});

describe('looksLikeHortExport', () => {
  it('detects Hort JSON but not HTML', () => {
    expect(looksLikeHortExport(`  ${JSON.stringify(minimal)}`)).toBe(true);
    expect(looksLikeHortExport('<!DOCTYPE NETSCAPE-Bookmark-file-1>')).toBe(false);
    expect(looksLikeHortExport('{"bookmarks":[]}')).toBe(false);
  });
});
