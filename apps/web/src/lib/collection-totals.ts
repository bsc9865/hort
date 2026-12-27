import type { CollectionSummary } from '@hort/shared';

type Counted = Pick<CollectionSummary, 'id' | 'parentId' | 'bookmarkCount' | 'smartQuery'>;

/**
 * Bookmarks in each collection including its sub-collections, as the filtered library list shows
 * them and the sidebar counts them – the one number shown wherever a collection is counted.
 * Matches of a smart list are not inside its parent (ADR 0044); a damaged parent chain that
 * loops is counted once.
 */
export function collectionTotals(collections: readonly Counted[]): Map<string, number> {
  const children = new Map<string, Counted[]>();
  for (const c of collections) {
    if (c.parentId !== null) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
  }
  const totals = new Map<string, number>();
  const totalOf = (c: Counted, seen: Set<string>): number => {
    const cached = totals.get(c.id);
    if (cached !== undefined) return cached;
    seen.add(c.id);
    const sum = (children.get(c.id) ?? [])
      .filter((child) => !seen.has(child.id) && child.smartQuery === null)
      .reduce((acc, child) => acc + totalOf(child, seen), c.bookmarkCount);
    totals.set(c.id, sum);
    return sum;
  };
  for (const c of collections) totalOf(c, new Set());
  return totals;
}
