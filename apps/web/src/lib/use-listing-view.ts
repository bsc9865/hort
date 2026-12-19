import {
  LIBRARY_LAYOUTS,
  type BookmarkSort,
  type LibraryLayout,
  type ListingView,
  type UpdateUserSettingsRequest,
  type UserSettings,
} from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo } from 'react';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';

/** Where layouts were kept before ADR 0106: in this browser, per collection. */
const LEGACY_KEY = 'hort.libraryLayout';

/** Layouts this browser remembered, as views to take over once: general and per collection. */
function legacyViews(): { general?: LibraryLayout; collections: Record<string, ListingView> } {
  const collections: Record<string, ListingView> = {};
  let general: LibraryLayout | undefined;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(LEGACY_KEY)) continue;
      const layout = LIBRARY_LAYOUTS.find((value) => value === localStorage.getItem(key));
      if (!layout) continue;
      if (key === LEGACY_KEY) general = layout;
      else collections[key.slice(LEGACY_KEY.length + 1)] = { layout };
    }
  } catch {
    // Storage blocked: nothing to take over.
  }
  return { ...(general ? { general } : {}), collections };
}

function forgetLegacy(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(LEGACY_KEY)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    // Storage blocked: there was nothing kept anyway.
  }
}

export interface ListingViewState {
  layout: LibraryLayout;
  sort: BookmarkSort;
  setLayout: (layout: LibraryLayout) => void;
  setSort: (sort: BookmarkSort) => void;
  /** Makes this view the general one and drops every collection's own (ADR 0106). */
  applyToAll: () => void;
  /** Whether "apply to all" would change anything. */
  canApplyToAll: boolean;
}

/**
 * How a listing is shown and ordered (ADR 0106): a collection with its own choice keeps it,
 * everything else follows the general view. Kept in the account, so it is the same on every
 * device; what a browser remembered before is taken over once.
 */
export function useListingView(collectionId?: string): ListingViewState {
  const queryClient = useQueryClient();
  const settings = useQuery(settingsQuery).data;
  const save = useMutation({
    mutationFn: (changes: UpdateUserSettingsRequest) => updateSettings(changes),
    onMutate: (changes) => {
      // Shown at once; the answer from the server replaces it.
      queryClient.setQueryData<UserSettings>(settingsKeys.all, (current) =>
        current ? { ...current, ...(changes as Partial<UserSettings>) } : current,
      );
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(settingsKeys.all, saved);
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: settingsKeys.all });
    },
  });
  const { mutate } = save;

  const general = useMemo(() => settings?.libraryView ?? {}, [settings?.libraryView]);
  const views = useMemo(() => settings?.collectionViews ?? {}, [settings?.collectionViews]);
  const own = collectionId ? views[collectionId] : undefined;
  const layout = own?.layout ?? general.layout ?? 'compact';
  const sort = own?.sort ?? general.sort ?? 'newest';

  // Once: layouts this browser remembered become the account's, unless it has views already.
  useEffect(() => {
    if (!settings) return;
    const legacy = legacyViews();
    const found = legacy.general !== undefined || Object.keys(legacy.collections).length > 0;
    if (!found) return;
    const empty =
      Object.keys(settings.libraryView).length === 0 &&
      Object.keys(settings.collectionViews).length === 0;
    if (empty) {
      mutate({
        ...(legacy.general ? { libraryView: { layout: legacy.general } } : {}),
        collectionViews: legacy.collections,
      });
    }
    forgetLegacy();
  }, [settings, mutate]);

  const change = useCallback(
    (part: ListingView) => {
      if (collectionId) {
        mutate({ collectionViews: { ...views, [collectionId]: { ...own, ...part } } });
      } else {
        mutate({ libraryView: { ...general, ...part } });
      }
    },
    [collectionId, general, own, views, mutate],
  );

  return {
    layout,
    sort,
    setLayout: (next) => {
      change({ layout: next });
    },
    setSort: (next) => {
      change({ sort: next });
    },
    applyToAll: () => {
      mutate({ libraryView: { layout, sort }, collectionViews: {} });
    },
    canApplyToAll:
      Object.keys(views).length > 0 ||
      general.layout !== layout ||
      (general.sort ?? 'newest') !== sort,
  };
}
