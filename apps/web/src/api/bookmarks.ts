import type {
  Bookmark,
  BookmarkListResponse,
  CreateBookmarkRequest,
  LinkPreviewResponse,
  UpdateBookmarkRequest,
} from '@hort/shared';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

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
  return unwrap(api.POST('/bookmarks', { body: { ...omitUndefined(body), url: body.url } }));
}

export function updateBookmark(id: string, changes: UpdateBookmarkRequest): Promise<Bookmark> {
  return unwrap(
    api.PATCH('/bookmarks/{id}', { params: { path: { id } }, body: omitUndefined(changes) }),
  );
}

/** Moves a bookmark to the trash. */
export async function trashBookmark(id: string): Promise<void> {
  await unwrap(api.DELETE('/bookmarks/{id}', { params: { path: { id } } }));
}

/** Restores a trashed bookmark with its previous status. */
export function restoreBookmark(id: string, status: 'active' | 'catalog'): Promise<Bookmark> {
  return updateBookmark(id, { status });
}
