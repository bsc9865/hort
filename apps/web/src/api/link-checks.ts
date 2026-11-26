import type { Bookmark, LinkCheckSummary } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const linkCheckKeys = { all: ['link-checks'] as const };

export const linkCheckSummaryQuery = queryOptions({
  queryKey: [...linkCheckKeys.all, 'summary'] as const,
  queryFn: ({ signal }): Promise<LinkCheckSummary> =>
    unwrap(api.GET('/link-checks/summary', { signal })),
});

/** Checks one link now; returns the bookmark with its new `linkCheck`. */
export function checkLink(id: string): Promise<Bookmark> {
  return unwrap(api.POST('/bookmarks/{id}/check', { params: { path: { id } } }));
}

/** Makes all links due; the server checks them in the background. */
export async function runLinkChecks(): Promise<number> {
  return (await unwrap(api.POST('/link-checks/run'))).scheduled;
}
