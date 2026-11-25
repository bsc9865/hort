import type {
  Bookmark,
  BookmarkListResponse,
  CreateBookmarkRequest,
  LinkPreviewResponse,
} from '@hort/shared';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { api, unwrap } from './client.js';

export const bookmarkKeys = {
  all: ['bookmarks'] as const,
  list: () => [...bookmarkKeys.all, 'list'] as const,
};

/** Library list, newest first. Polls while background metadata is still loading. */
export const bookmarkListQuery = infiniteQueryOptions({
  queryKey: bookmarkKeys.list(),
  initialPageParam: undefined as string | undefined,
  queryFn: ({ pageParam }): Promise<BookmarkListResponse> =>
    unwrap(api.GET('/bookmarks', { params: { query: pageParam ? { cursor: pageParam } : {} } })),
  getNextPageParam: (last) => last.nextCursor ?? undefined,
  refetchInterval: (query) =>
    query.state.data?.pages.some((page) => page.items.some((b) => b.metadataState === 'pending'))
      ? 2000
      : false,
});

export function previewLink(url: string, signal?: AbortSignal): Promise<LinkPreviewResponse> {
  return unwrap(api.POST('/link-preview', { body: { url }, ...(signal ? { signal } : {}) }));
}

export function createBookmark(body: CreateBookmarkRequest): Promise<Bookmark> {
  // Drop undefined optionals: the OpenAPI types want keys omitted, Zod infers `| undefined`.
  const clean = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
  return unwrap(api.POST('/bookmarks', { body: { ...clean, url: body.url } }));
}
