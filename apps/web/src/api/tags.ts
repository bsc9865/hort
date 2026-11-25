import type { TagListResponse } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const tagKeys = {
  all: ['tags'] as const,
  suggest: (q: string) => [...tagKeys.all, 'suggest', q] as const,
};

/** Tag suggestions for the input `q` (most used tags when empty). */
export function tagSuggestQuery(q: string, limit = 8) {
  return queryOptions({
    queryKey: [...tagKeys.suggest(q), limit],
    queryFn: ({ signal }): Promise<TagListResponse> =>
      unwrap(api.GET('/tags', { params: { query: { q, limit } }, signal })),
    staleTime: 30 * 1000,
  });
}
