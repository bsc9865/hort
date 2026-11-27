import type {
  AddMemberRequest,
  Bookmark,
  CollectionMember,
  CreateSharedBookmarkRequest,
  MemberRole,
  SharedBookmarkList,
  SharedCollection,
  UpdateSharedBookmarkRequest,
} from '@hort/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const sharingKeys = {
  all: ['sharing'] as const,
  shared: ['sharing', 'shared'] as const,
  members: (id: string) => ['sharing', 'members', id] as const,
  bookmarks: (id: string, q: string) => ['sharing', 'bookmarks', id, q] as const,
};

export const sharedWithMeQuery = queryOptions({
  queryKey: sharingKeys.shared,
  queryFn: async ({ signal }): Promise<SharedCollection[]> =>
    (await unwrap(api.GET('/shared', { signal }))).items,
});

export function membersQuery(id: string) {
  return queryOptions({
    queryKey: sharingKeys.members(id),
    queryFn: async ({ signal }): Promise<CollectionMember[]> =>
      (await unwrap(api.GET('/collections/{id}/members', { params: { path: { id } }, signal })))
        .items,
  });
}

export function sharedBookmarksQuery(id: string, q: string) {
  return infiniteQueryOptions({
    queryKey: sharingKeys.bookmarks(id, q),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }): Promise<SharedBookmarkList> =>
      unwrap(
        api.GET('/shared/{id}/bookmarks', {
          params: {
            path: { id },
            query: { ...(q ? { q } : {}), ...(pageParam ? { cursor: pageParam } : {}) },
          },
          signal,
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: (previous) => previous,
  });
}

export function addMember(id: string, body: AddMemberRequest): Promise<CollectionMember> {
  return unwrap(
    api.POST('/collections/{id}/members', {
      params: { path: { id } },
      body: { email: body.email, role: body.role ?? 'viewer' },
    }),
  );
}

export function setMemberRole(
  id: string,
  userId: string,
  role: MemberRole,
): Promise<CollectionMember> {
  return unwrap(
    api.PATCH('/collections/{id}/members/{userId}', {
      params: { path: { id, userId } },
      body: { role },
    }),
  );
}

export async function removeMember(id: string, userId: string): Promise<void> {
  await unwrap(
    api.DELETE('/collections/{id}/members/{userId}', { params: { path: { id, userId } } }),
  );
}

export async function leaveShared(id: string): Promise<void> {
  await unwrap(api.DELETE('/shared/{id}/membership', { params: { path: { id } } }));
}

export function addSharedBookmark(
  id: string,
  body: CreateSharedBookmarkRequest,
): Promise<Bookmark> {
  return unwrap(
    api.POST('/shared/{id}/bookmarks', {
      params: { path: { id } },
      body: { ...omitUndefined(body), url: body.url },
    }),
  );
}

export function updateSharedBookmark(
  id: string,
  bookmarkId: string,
  body: UpdateSharedBookmarkRequest,
): Promise<Bookmark> {
  return unwrap(
    api.PATCH('/shared/{id}/bookmarks/{bookmarkId}', {
      params: { path: { id, bookmarkId } },
      body: omitUndefined(body),
    }),
  );
}

export async function removeSharedBookmark(id: string, bookmarkId: string): Promise<boolean> {
  return (
    await unwrap(
      api.DELETE('/shared/{id}/bookmarks/{bookmarkId}', { params: { path: { id, bookmarkId } } }),
    )
  ).trashed;
}
