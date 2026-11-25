import type { UpdateUserSettingsRequest, UserSettings } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const settingsKeys = { all: ['settings'] as const };

export const settingsQuery = queryOptions({
  queryKey: settingsKeys.all,
  queryFn: (): Promise<UserSettings> => unwrap(api.GET('/settings')),
});

export function updateSettings(changes: UpdateUserSettingsRequest): Promise<UserSettings> {
  return unwrap(api.PATCH('/settings', { body: omitUndefined(changes) }));
}
