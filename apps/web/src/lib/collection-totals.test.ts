import { describe, expect, it } from 'vitest';
import { collectionTotals } from './collection-totals.js';

const c = (
  id: string,
  parentId: string | null,
  bookmarkCount: number,
  smartQuery: string | null = null,
) => ({
  id,
  parentId,
  bookmarkCount,
  smartQuery,
});

describe('collectionTotals', () => {
  it('counts a collection with its sub-collections, without smart lists', () => {
    const totals = collectionTotals([
      c('yt', null, 0),
      c('music', 'yt', 120),
      c('jazz', 'music', 30),
      c('talks', 'yt', 150),
      c('smart', 'yt', 999, 'is:unread'),
    ]);
    expect(totals.get('yt')).toBe(300);
    expect(totals.get('music')).toBe(150);
    expect(totals.get('smart')).toBe(999);
  });

  it('survives a parent chain that loops', () => {
    const totals = collectionTotals([c('a', 'b', 1), c('b', 'a', 2)]);
    expect(totals.get('a')).toBe(3);
    expect(totals.get('b')).toBe(2);
  });
});
