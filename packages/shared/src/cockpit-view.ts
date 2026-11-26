import type { DashboardGroup, DashboardItem, DashboardTab } from './dashboard.js';

/**
 * Display helpers for the cockpit, shared by the web app and the extension's new-tab page
 * (pure functions, no DOM).
 */

/** Lower case without diacritics: "Café" → "cafe", so typing without accents still matches. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // Stored URLs are validated; match against the raw string otherwise.
    return url;
  }
}

/** Links in display order: alphabetical groups sort by title (locale-aware), others keep their order. */
export function displayItems(group: DashboardGroup, locale: string): DashboardItem[] {
  if (group.sortMode !== 'alpha') return group.items;
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  const title = (item: DashboardItem) => item.bookmark.title || item.bookmark.url;
  return [...group.items].sort((a, b) => collator.compare(title(a), title(b)));
}

/** Groups per column (1-based columns beyond the tab's count land in the last column). */
export function columnsOf(tab: DashboardTab): DashboardGroup[][] {
  const columns: DashboardGroup[][] = Array.from({ length: tab.columns }, () => []);
  for (const group of tab.groups) columns[Math.min(group.column, tab.columns) - 1]?.push(group);
  return columns;
}

/** Quick filter words, folded (case and accents do not matter). */
export function filterWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

/** Every word must appear in the link's title, address or its group's name. */
export function itemMatches(words: string[], item: DashboardItem, groupName: string): boolean {
  if (words.length === 0) return true;
  const { title, url } = item.bookmark;
  const text = fold(`${title} ${host(url)} ${url} ${groupName}`);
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
