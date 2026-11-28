import type { AiSettings, AiStatus, AiTestResult, UpdateAiSettings } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const aiKeys = {
  all: ['ai'] as const,
  status: ['ai', 'status'] as const,
  settings: ['ai', 'settings'] as const,
};

/** What this person can use; polls while the semantic index is being built. */
export const aiStatusQuery = queryOptions({
  queryKey: aiKeys.status,
  queryFn: ({ signal }): Promise<AiStatus> => unwrap(api.GET('/ai/status', { signal })),
  staleTime: 60_000,
});

export const aiSettingsQuery = queryOptions({
  queryKey: aiKeys.settings,
  queryFn: ({ signal }): Promise<AiSettings> => unwrap(api.GET('/admin/ai', { signal })),
});

export function saveAiSettings(body: UpdateAiSettings): Promise<AiSettings> {
  const { apiKey, ...rest } = body;
  return unwrap(
    api.PUT('/admin/ai', { body: { ...rest, ...(apiKey === undefined ? {} : { apiKey }) } }),
  );
}

export function testAi(): Promise<AiTestResult> {
  return unwrap(api.POST('/admin/ai/test'));
}
