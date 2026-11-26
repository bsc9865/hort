import type { DashboardGroup, DashboardItem, DashboardTab } from '@hort/shared';
import { fold } from './fuzzy.js';
import { hostname } from './url.js';

/** Query words, folded (case and accents do not matter). */
export function filterWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

/** Every word must appear in the link's title, address or its group's name. */
export function itemMatches(words: string[], item: DashboardItem, groupName: string): boolean {
  if (words.length === 0) return true;
  const { title, url } = item.bookmark;
  const text = fold(`${title} ${hostname(url)} ${url} ${groupName}`);
  return words.every((word) => text.includes(word));
}

/** Groups with only their matching links; groups without matches are left out. */
export function filterGroups(groups: DashboardGroup[], words: string[]): DashboardGroup[] {
  if (words.length === 0) return groups;
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => itemMatches(words, item, group.name)),
    }))
    .filter((group) => group.items.length > 0);
}

/** Matching links per tab. */
export function matchCounts(tabs: DashboardTab[], words: string[]): Map<string, number> {
  return new Map(
    tabs.map((tab) => [
      tab.id,
      filterGroups(tab.groups, words).reduce((sum, group) => sum + group.items.length, 0),
    ]),
  );
}
