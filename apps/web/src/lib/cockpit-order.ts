import type { Dashboard, DashboardGroup, DashboardItem, DashboardTab } from '@hort/shared';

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

function findGroup(dashboard: Dashboard, groupId: string): DashboardGroup | undefined {
  for (const tab of dashboard.tabs) {
    const group = tab.groups.find((g) => g.id === groupId);
    if (group) return group;
  }
  return undefined;
}

export interface ItemMove {
  dashboard: Dashboard;
  /** New order of the target group (what the API needs). */
  targetItemIds: string[];
}

/**
 * Moves a link to `index` in the target group (same or another group). Returns null when
 * nothing changes or the bookmark is already in the target group.
 */
export function moveItem(
  dashboard: Dashboard,
  itemId: string,
  targetGroupId: string,
  index: number,
): ItemMove | null {
  let moving: DashboardItem | undefined;
  let sourceGroupId: string | undefined;
  for (const tab of dashboard.tabs) {
    for (const group of tab.groups) {
      const found = group.items.find((i) => i.id === itemId);
      if (found) {
        moving = found;
        sourceGroupId = group.id;
      }
    }
  }
  const target = findGroup(dashboard, targetGroupId);
  if (!moving || !target || !sourceGroupId) return null;
  const item = moving;
  if (
    sourceGroupId !== targetGroupId &&
    target.items.some((i) => i.bookmark.id === item.bookmark.id)
  ) {
    return null;
  }

  const remaining = target.items.filter((i) => i.id !== itemId);
  const clamped = Math.max(0, Math.min(index, remaining.length));
  const targetItems = [...remaining.slice(0, clamped), item, ...remaining.slice(clamped)];
  const unchanged =
    sourceGroupId === targetGroupId && targetItems.every((i, n) => i.id === target.items[n]?.id);
  if (unchanged) return null;

  return {
    targetItemIds: targetItems.map((i) => i.id),
    dashboard: {
      tabs: dashboard.tabs.map((tab) => ({
        ...tab,
        groups: tab.groups.map((group) => {
          if (group.id === targetGroupId) return { ...group, items: targetItems };
          if (group.id === sourceGroupId)
            return { ...group, items: group.items.filter((i) => i.id !== itemId) };
          return group;
        }),
      })),
    },
  };
}

export interface GroupMove {
  dashboard: Dashboard;
  /** Column layout of the tab (group ids per column) – what the API needs. */
  columns: string[][];
}

/** Moves a group to `index` in `column` (1-based) of its tab. Returns null when nothing changes. */
export function moveGroup(
  dashboard: Dashboard,
  tabId: string,
  groupId: string,
  column: number,
  index: number,
): GroupMove | null {
  const tab = dashboard.tabs.find((t) => t.id === tabId);
  const group = tab?.groups.find((g) => g.id === groupId);
  if (!tab || !group) return null;
  const targetColumn = Math.max(1, Math.min(column, tab.columns));

  const columns = columnsOf(tab).map((groups) => groups.filter((g) => g.id !== groupId));
  const target = columns[targetColumn - 1] ?? [];
  const clamped = Math.max(0, Math.min(index, target.length));
  target.splice(clamped, 0, group);
  const layout = columns.map((groups) => groups.map((g) => g.id));
  const before = columnsOf(tab).map((groups) => groups.map((g) => g.id));
  if (JSON.stringify(before) === JSON.stringify(layout)) return null;

  const ordered = columns.flatMap((groups, n) => groups.map((g) => ({ ...g, column: n + 1 })));
  return {
    columns: layout,
    dashboard: {
      tabs: dashboard.tabs.map((t) => (t.id === tabId ? { ...t, groups: ordered } : t)),
    },
  };
}

/** Moves a tab to `index`. Returns the new tab id order, or null when nothing changes. */
export function moveTab(
  dashboard: Dashboard,
  tabId: string,
  index: number,
): { dashboard: Dashboard; tabIds: string[] } | null {
  const tab = dashboard.tabs.find((t) => t.id === tabId);
  if (!tab) return null;
  const rest = dashboard.tabs.filter((t) => t.id !== tabId);
  const clamped = Math.max(0, Math.min(index, rest.length));
  const tabs = [...rest.slice(0, clamped), tab, ...rest.slice(clamped)];
  if (tabs.every((t, n) => t.id === dashboard.tabs[n]?.id)) return null;
  return { dashboard: { tabs }, tabIds: tabs.map((t) => t.id) };
}
