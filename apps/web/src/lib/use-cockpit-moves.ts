import type { Dashboard, GroupSortMode } from '@hort/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { dashboardApi, dashboardKeys } from '../api/dashboard.js';
import { moveGroup, moveItem, moveTab } from './cockpit-order.js';

/**
 * Cockpit reordering with optimistic updates: the cache changes at once, the API call follows,
 * and on failure the cockpit is reloaded from the server and the error exposed.
 */
export function useCockpitMoves() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<unknown>(null);

  const apply = useCallback(
    async (next: Dashboard, request: () => Promise<unknown>) => {
      setError(null);
      await queryClient.cancelQueries({ queryKey: dashboardKeys.all });
      queryClient.setQueryData<Dashboard>(dashboardKeys.all, next);
      try {
        await request();
      } catch (cause) {
        setError(cause);
      } finally {
        await queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
      }
    },
    [queryClient],
  );

  const current = useCallback(
    () => queryClient.getQueryData<Dashboard>(dashboardKeys.all),
    [queryClient],
  );

  return {
    error,
    clearError: () => {
      setError(null);
    },
    /** Moves a link to `index` in a group; false if not possible (e.g. duplicate bookmark). */
    moveItemTo: async (itemId: string, groupId: string, index: number): Promise<boolean> => {
      const dashboard = current();
      const result = dashboard ? moveItem(dashboard, itemId, groupId, index) : null;
      if (!result) return false;
      await apply(result.dashboard, () =>
        dashboardApi.setGroupItems(groupId, result.targetItemIds),
      );
      return true;
    },
    moveGroupTo: async (tabId: string, groupId: string, column: number, index: number) => {
      const dashboard = current();
      const result = dashboard ? moveGroup(dashboard, tabId, groupId, column, index) : null;
      if (result)
        await apply(result.dashboard, () => dashboardApi.setTabLayout(tabId, result.columns));
    },
    moveTabTo: async (tabId: string, index: number) => {
      const dashboard = current();
      const result = dashboard ? moveTab(dashboard, tabId, index) : null;
      if (result) await apply(result.dashboard, () => dashboardApi.reorderTabs(result.tabIds));
    },
    setSortMode: async (groupId: string, sortMode: GroupSortMode) => {
      const dashboard = current();
      if (!dashboard) return;
      const next: Dashboard = {
        tabs: dashboard.tabs.map((tab) => ({
          ...tab,
          groups: tab.groups.map((g) => (g.id === groupId ? { ...g, sortMode } : g)),
        })),
      };
      await apply(next, () => dashboardApi.updateGroup(groupId, { sortMode }));
    },
  };
}
