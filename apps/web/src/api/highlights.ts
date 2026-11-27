import type {
  AllHighlightsResponse,
  CreateHighlightRequest,
  Highlight,
  HighlightColor,
  UpdateHighlightRequest,
} from '@hort/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const highlightKeys = {
  all: ['highlights'] as const,
  bookmark: (bookmarkId: string) => [...highlightKeys.all, 'bookmark', bookmarkId] as const,
  list: (q: string, color: string) => [...highlightKeys.all, 'list', q, color] as const,
};

export function highlightsQuery(bookmarkId: string) {
  return queryOptions({
    queryKey: highlightKeys.bookmark(bookmarkId),
    queryFn: async ({ signal }): Promise<Highlight[]> =>
      (
        await unwrap(
          api.GET('/bookmarks/{id}/highlights', { params: { path: { id: bookmarkId } }, signal }),
        )
      ).items,
  });
}

export function allHighlightsQuery(q: string, color: HighlightColor | '') {
  return infiniteQueryOptions({
    queryKey: highlightKeys.list(q, color),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }): Promise<AllHighlightsResponse> =>
      unwrap(
        api.GET('/highlights', {
          params: {
            query: {
              ...(q ? { q } : {}),
              ...(color ? { color } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
          signal,
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: (previous) => previous,
  });
}

export function createHighlight(
  bookmarkId: string,
  body: CreateHighlightRequest,
): Promise<Highlight> {
  return unwrap(
    api.POST('/bookmarks/{id}/highlights', { params: { path: { id: bookmarkId } }, body }),
  );
}

export function updateHighlight(id: string, body: UpdateHighlightRequest): Promise<Highlight> {
  return unwrap(
    api.PATCH('/highlights/{id}', { params: { path: { id } }, body: omitUndefined(body) }),
  );
}

export async function deleteHighlight(id: string): Promise<void> {
  await unwrap(api.DELETE('/highlights/{id}', { params: { path: { id } } }));
}
