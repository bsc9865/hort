import type {
  Bookmark,
  BookmarkListResponse,
  BookmarkSort,
  BulkAction,
  BulkResponse,
  DuplicateListResponse,
  MergeResponse,
  CreateBookmarkRequest,
  LinkPreviewResponse,
  SearchMode,
  UpdateBookmarkRequest,
} from '@hort/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const bookmarkKeys = {
  all: ['bookmarks'] as const,
  /** One cache entry per view and search query ('' = plain listing). */
  list: (
    q = '',
    view: LibraryView = 'library',
    collectionId = '',
    similarTo = '',
    mode: SearchMode = 'all',
    sort: BookmarkSort = 'newest',
  ) => [...bookmarkKeys.all, 'list', view, collectionId, q, similarTo, mode, sort] as const,
  duplicates: () => [...bookmarkKeys.all, 'duplicates'] as const,
};

export type LibraryView = 'library' | 'catalog' | 'trash';

/**
 * Library list (newest first) or search results (ranked) for `q`. Polls while background
 * metadata is still loading.
 */
/** `similarTo`: bookmarks similar in meaning to this one (ADR 0047); wins over the rest. */
export function bookmarkListQuery(
  q = '',
  view: LibraryView = 'library',
  collectionId = '',
  similarTo = '',
  mode: SearchMode = 'all',
  sort: BookmarkSort = 'newest',
) {
  const search = q.trim();
  return infiniteQueryOptions({
    queryKey: bookmarkKeys.list(search, view, collectionId, similarTo, mode, sort),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }): Promise<BookmarkListResponse> =>
      unwrap(
        api.GET('/bookmarks', {
          params: {
            query: {
              ...(pageParam ? { cursor: pageParam } : {}),
              // A search covers library and catalog; the view only filters plain listings.
              ...(similarTo ? { similarTo } : search ? { q: search } : { view }),
              ...(!search && !similarTo && collectionId ? { collectionId } : {}),
              // Where the words are looked for (ADR 0089).
              ...(search && !similarTo && mode !== 'all' ? { mode } : {}),
              // The order of a plain listing (ADR 0106); search keeps its relevance order.
              ...(!search && !similarTo && sort !== 'newest' ? { sort } : {}),
            },
          },
          signal,
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Keep showing the previous results while the next query loads (no flicker while typing).
    placeholderData: (previous) => previous,
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) => page.items.some((b) => b.metadataState === 'pending'))
        ? 2000
        : false,
  });
}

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

/** Stores the main color the browser measured for an image bookmark (ADR 0072). */
export function setImageColor(id: string, color: string): Promise<Bookmark> {
  return unwrap(api.PUT('/bookmarks/{id}/color', { params: { path: { id } }, body: { color } }));
}

/** Moves a bookmark to the trash. */
export async function trashBookmark(id: string): Promise<void> {
  await unwrap(api.DELETE('/bookmarks/{id}', { params: { path: { id } } }));
}

/** Restores a trashed bookmark with its previous status. */
export function restoreBookmark(id: string, status: 'active' | 'catalog'): Promise<Bookmark> {
  return updateBookmark(id, { status });
}

/** Deletes a bookmark from the trash for good (no undo). */
export async function deleteForever(id: string): Promise<void> {
  await unwrap(api.DELETE('/trash/{id}', { params: { path: { id } } }));
}

/** Empties the trash; returns how many bookmarks were deleted. */
export async function emptyTrash(): Promise<number> {
  return (await unwrap(api.DELETE('/trash'))).deleted;
}

/** Applies one action to many bookmarks; `operationId` undoes it (null for "delete forever"). */
export function bulkAction(ids: string[], action: BulkAction): Promise<BulkResponse> {
  return unwrap(api.POST('/bookmarks/bulk', { body: { ids, action } }));
}

/** Undoes a bulk operation; returns how many bookmarks were restored. */
export async function undoBulk(operationId: string): Promise<number> {
  return (
    await unwrap(api.POST('/bookmarks/bulk/{id}/undo', { params: { path: { id: operationId } } }))
  ).restored;
}

/** Groups of bookmarks with the same (normalized) address. */
export const duplicatesQuery = queryOptions({
  queryKey: bookmarkKeys.duplicates(),
  queryFn: ({ signal }): Promise<DuplicateListResponse> =>
    unwrap(api.GET('/bookmarks/duplicates', { signal })),
});

/** Merges `mergeIds` into `keepId`; the merged bookmarks move to the trash. */
export function mergeBookmarks(keepId: string, mergeIds: string[]): Promise<MergeResponse> {
  return unwrap(api.POST('/bookmarks/merge', { body: { keepId, mergeIds } }));
}

/** One bookmark (e.g. for its archive page). */
export function bookmarkQuery(id: string) {
  return queryOptions({
    queryKey: [...bookmarkKeys.all, 'one', id] as const,
    queryFn: ({ signal }): Promise<Bookmark> =>
      unwrap(api.GET('/bookmarks/{id}', { params: { path: { id } }, signal })),
  });
}
