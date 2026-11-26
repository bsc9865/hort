import type { DashboardGroup, DashboardTab } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { filterGroups, filterWords, matchCounts } from './cockpit-filter.js';

const item = (id: string, title: string, url: string) => ({
  id,
  color: null,
  bookmark: { id: `b-${id}`, url, title, faviconUrl: null },
});

const group = (id: string, name: string, items: ReturnType<typeof item>[]): DashboardGroup => ({
  id,
  tabId: 't1',
  name,
  color: null,
  column: 1,
  sortMode: 'manual',
  items,
});

const radio = group('g1', 'Radio', [
  item('1', 'Café Funk', 'https://funk.example.org/'),
  item('2', 'Händler', 'https://shop.example.com/radios'),
]);
const dev = group('g2', 'Dev', [item('3', 'Gitea', 'https://git.example.net/')]);

describe('cockpit filter', () => {
  it('matches title, address and group name, ignoring case and accents', () => {
    expect(filterGroups([radio, dev], filterWords('cafe'))).toEqual([
      { ...radio, items: [radio.items[0]] },
    ]);
    expect(filterGroups([radio, dev], filterWords('shop'))[0]?.items.map((i) => i.id)).toEqual([
      '2',
    ]);
    expect(filterGroups([radio, dev], filterWords('radio'))[0]?.items).toHaveLength(2);
    expect(filterGroups([radio, dev], filterWords('dev git'))[0]?.items.map((i) => i.id)).toEqual([
      '3',
    ]);
  });

  it('keeps everything for an empty query and drops groups without matches', () => {
    expect(filterGroups([radio, dev], filterWords('  '))).toEqual([radio, dev]);
    expect(filterGroups([radio, dev], filterWords('nothing'))).toEqual([]);
  });

  it('counts matches per tab', () => {
    const tabs = [
      { id: 't1', groups: [radio] },
      { id: 't2', groups: [dev] },
    ] as DashboardTab[];
    expect(matchCounts(tabs, filterWords('example'))).toEqual(
      new Map([
        ['t1', 2],
        ['t2', 1],
      ]),
    );
  });
});
