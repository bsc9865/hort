import type { Dashboard, DashboardGroup } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { columnsOf, displayItems, moveGroup, moveItem, moveTab } from './cockpit-order.js';

const item = (id: string, title = id, bookmarkId = `b-${id}`) => ({
  id,
  color: null,
  bookmark: { id: bookmarkId, url: `https://${id}.example/`, title, faviconUrl: null },
});
const group = (
  id: string,
  tabId: string,
  column: number,
  items: ReturnType<typeof item>[] = [],
): DashboardGroup => ({
  id,
  tabId,
  name: id,
  color: null,
  column,
  sortMode: 'manual',
  items,
});

function dashboard(): Dashboard {
  return {
    tabs: [
      {
        id: 't1',
        name: 'One',
        color: null,
        columns: 2,
        groups: [
          group('g1', 't1', 1, [item('a'), item('b'), item('c')]),
          group('g2', 't1', 1),
          group('g3', 't1', 2, [item('d')]),
        ],
      },
      { id: 't2', name: 'Two', color: null, columns: 1, groups: [] },
    ],
  };
}

const ids = (d: Dashboard, groupId: string) =>
  d.tabs
    .flatMap((t) => t.groups)
    .find((g) => g.id === groupId)
    ?.items.map((i) => i.id);

describe('moveItem', () => {
  it('reorders within a group', () => {
    const result = moveItem(dashboard(), 'a', 'g1', 2);
    expect(result?.targetItemIds).toEqual(['b', 'c', 'a']);
    expect(ids(result?.dashboard ?? dashboard(), 'g1')).toEqual(['b', 'c', 'a']);
  });

  it('moves to another group at a position', () => {
    const result = moveItem(dashboard(), 'b', 'g3', 0);
    expect(result?.targetItemIds).toEqual(['b', 'd']);
    expect(ids(result?.dashboard ?? dashboard(), 'g1')).toEqual(['a', 'c']);
  });

  it('clamps the index and returns null when nothing changes', () => {
    expect(moveItem(dashboard(), 'a', 'g2', 99)?.targetItemIds).toEqual(['a']);
    expect(moveItem(dashboard(), 'a', 'g1', 0)).toBeNull();
  });

  it('refuses to put the same bookmark twice into a group', () => {
    const d = dashboard();
    d.tabs[0]?.groups[2]?.items.push(item('x', 'x', 'b-a'));
    expect(moveItem(d, 'a', 'g3', 0)).toBeNull();
  });
});

describe('moveGroup', () => {
  it('moves a group to another column and position', () => {
    const result = moveGroup(dashboard(), 't1', 'g1', 2, 1);
    expect(result?.columns).toEqual([['g2'], ['g3', 'g1']]);
    expect(result?.dashboard.tabs[0]?.groups.find((g) => g.id === 'g1')?.column).toBe(2);
  });

  it('reorders within a column and clamps the column', () => {
    expect(moveGroup(dashboard(), 't1', 'g2', 1, 0)?.columns).toEqual([['g2', 'g1'], ['g3']]);
    expect(moveGroup(dashboard(), 't1', 'g1', 9, 9)?.columns).toEqual([['g2'], ['g3', 'g1']]);
    expect(moveGroup(dashboard(), 't1', 'g1', 1, 0)).toBeNull();
  });
});

describe('moveTab', () => {
  it('reorders tabs', () => {
    expect(moveTab(dashboard(), 't2', 0)?.tabIds).toEqual(['t2', 't1']);
    expect(moveTab(dashboard(), 't1', 0)).toBeNull();
  });
});

describe('displayItems and columnsOf', () => {
  it('sorts alphabetical groups locale-aware without touching the stored order', () => {
    const g = {
      ...group('g', 't', 1, [
        item('1', 'zebra'),
        item('2', 'Äpfel'),
        item('3', 'apple 10'),
        item('4', 'apple 9'),
      ]),
      sortMode: 'alpha' as const,
    };
    expect(displayItems(g, 'de').map((i) => i.bookmark.title)).toEqual([
      'Äpfel',
      'apple 9',
      'apple 10',
      'zebra',
    ]);
    expect(g.items.map((i) => i.id)).toEqual(['1', '2', '3', '4']);
  });

  it('puts overflow groups into the last column', () => {
    const tab = {
      id: 't',
      name: 't',
      color: null,
      columns: 2,
      groups: [group('a', 't', 1), group('b', 't', 6)],
    };
    expect(columnsOf(tab).map((c) => c.map((g) => g.id))).toEqual([['a'], ['b']]);
  });
});
