import type { Rediscover } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const rediscoverKeys = {
  all: ['rediscover'] as const,
  page: (round: number) => ['rediscover', 'page', round] as const,
  due: ['rediscover', 'due'] as const,
};

/** `round` changes the random pick ("show others"). */
export function rediscoverQuery(round: number) {
  return queryOptions({
    queryKey: rediscoverKeys.page(round),
    queryFn: ({ signal }): Promise<Rediscover> =>
      unwrap(
        api.GET('/rediscover', {
          // getTimezoneOffset is minutes *behind* UTC; the API wants the offset from UTC.
          params: { query: { utcOffset: -new Date().getTimezoneOffset(), round } },
          signal,
        }),
      ),
  });
}

/** How many reminders are due (for the hint in the cockpit). */
export const dueCountQuery = queryOptions({
  queryKey: rediscoverKeys.due,
  queryFn: async ({ signal }): Promise<number> =>
    (await unwrap(api.GET('/bookmarks', { params: { query: { q: 'is:due', limit: 1 } }, signal })))
      .total ?? 0,
  staleTime: 60_000,
});
