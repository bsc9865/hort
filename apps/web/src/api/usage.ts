import type { CleanupSuggestions, UsageSuggestionKind, UsageSuggestions } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const usageKeys = { all: ['usage-suggestions'] as const };

/** Tidy-up suggestions from usage tracking (ADR 0050). */
export const usageSuggestionsQuery = queryOptions({
  queryKey: usageKeys.all,
  queryFn: ({ signal }): Promise<UsageSuggestions> =>
    unwrap(api.GET('/suggestions/usage', { signal })),
});

export async function dismissUsageSuggestion(
  bookmarkId: string,
  kind: UsageSuggestionKind,
): Promise<void> {
  await unwrap(api.POST('/suggestions/usage/dismiss', { body: { bookmarkId, kind } }));
}

export const cleanupKeys = { all: ['cleanup-suggestions'] as const };

/** Cleanup assistant (ADR 0056): similar tags, unused tags, empty collections, duplicates. */
export const cleanupSuggestionsQuery = queryOptions({
  queryKey: cleanupKeys.all,
  queryFn: ({ signal }): Promise<CleanupSuggestions> =>
    unwrap(api.GET('/suggestions/cleanup', { signal })),
});
