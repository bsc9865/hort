import type { ListingView, UpdateUserSettingsRequest, UserSettings } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const settingsKeys = { all: ['settings'] as const };

export const settingsQuery = queryOptions({
  queryKey: settingsKeys.all,
  queryFn: (): Promise<UserSettings> => unwrap(api.GET('/settings')),
});

/** A view with only the parts chosen (unset parts follow the general view, ADR 0106). */
const chosen = (view: ListingView) => ({
  ...(view.layout ? { layout: view.layout } : {}),
  ...(view.sort ? { sort: view.sort } : {}),
});

export function updateSettings(changes: UpdateUserSettingsRequest): Promise<UserSettings> {
  const { libraryView, collectionViews, ...rest } = changes;
  return unwrap(
    api.PATCH('/settings', {
      body: {
        ...omitUndefined(rest),
        ...(libraryView ? { libraryView: chosen(libraryView) } : {}),
        ...(collectionViews
          ? {
              collectionViews: Object.fromEntries(
                Object.entries(collectionViews).map(([id, view]) => [id, chosen(view)]),
              ),
            }
          : {}),
      },
    }),
  );
}
