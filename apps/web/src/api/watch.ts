import type { PageChanges } from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const watchKeys = {
  all: ['page-changes'] as const,
  one: (id: string) => ['page-changes', id] as const,
};

/** Watch state and paragraph diff of a bookmark's page (ADR 0055). */
export function pageChangesQuery(bookmarkId: string) {
  return queryOptions({
    queryKey: watchKeys.one(bookmarkId),
    queryFn: ({ signal }): Promise<PageChanges> =>
      unwrap(api.GET('/bookmarks/{id}/changes', { params: { path: { id: bookmarkId } }, signal })),
  });
}

export async function markChangesSeen(bookmarkId: string): Promise<void> {
  await unwrap(api.POST('/bookmarks/{id}/changes/seen', { params: { path: { id: bookmarkId } } }));
}
