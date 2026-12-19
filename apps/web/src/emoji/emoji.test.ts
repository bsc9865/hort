import { describe, expect, it } from 'vitest';
import { isCollectionIcon } from '@hort/shared';
import { EMOJI_GROUPS, loadEmoji, searchEmoji } from './emoji.js';

const all = await loadEmoji();
const found = (query: string, count = 5) =>
  searchEmoji(all, query)
    .slice(0, count)
    .map((entry) => entry.emoji);

describe('emoji data', () => {
  it('has every group, and every emoji is a valid collection symbol', () => {
    expect(all.length).toBeGreaterThan(1500);
    expect(new Set(all.map((entry) => entry.group))).toEqual(new Set(EMOJI_GROUPS));
    expect(all.filter((entry) => !isCollectionIcon(entry.emoji)).map((e) => e.emoji)).toEqual([]);
  });
});

describe('searchEmoji', () => {
  it('finds a dog in German and English, the plain dog first', () => {
    expect(found('Hund', 1)).toEqual(['🐕']);
    expect(found('hund')).toEqual(expect.arrayContaining(['🐕', '🐶']));
    expect(found('dog', 1)).toEqual(['🐕']);
    expect(found('hund', 20)).toEqual(expect.arrayContaining(['🦮', '🐩']));
  });

  it('ignores case and accents, needs every word', () => {
    expect(found('kase', 3)).toContain('🧀');
    expect(found('Käse', 3)).toContain('🧀');
    expect(found('rot herz', 3)).toContain('❤️');
    expect(searchEmoji(all, 'zzzz')).toEqual([]);
    expect(searchEmoji(all, '   ')).toEqual([]);
  });
});
