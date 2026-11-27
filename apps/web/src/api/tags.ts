import {
  tagKey,
  type CreateTagRequest,
  type MergeTagsRequest,
  type Tag,
  type TagColor,
  type TagListResponse,
  type TagOperationResponse,
  type UpdateTagRequest,
} from '@hort/shared';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const tagKeys = {
  all: ['tags'] as const,
  suggest: (q: string) => [...tagKeys.all, 'suggest', q] as const,
  list: () => [...tagKeys.all, 'list'] as const,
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

/** All tags of the user (tag manager, tag colors in lists). */
export const allTagsQuery = queryOptions({
  queryKey: tagKeys.list(),
  queryFn: async ({ signal }): Promise<Tag[]> =>
    (await unwrap(api.GET('/tags', { params: { query: { limit: 10_000 } }, signal }))).items,
  staleTime: 30 * 1000,
});

export function createTag(body: CreateTagRequest): Promise<Tag> {
  return unwrap(
    api.POST('/tags', {
      body: { name: body.name, parentId: body.parentId ?? null, color: body.color ?? null },
    }),
  );
}

export function updateTag(id: string, body: UpdateTagRequest): Promise<Tag> {
  return unwrap(api.PATCH('/tags/{id}', { params: { path: { id } }, body: omitUndefined(body) }));
}

export function deleteTag(id: string): Promise<TagOperationResponse> {
  return unwrap(api.DELETE('/tags/{id}', { params: { path: { id } } }));
}

export function mergeTags(body: MergeTagsRequest): Promise<TagOperationResponse> {
  return unwrap(api.POST('/tags/merge', { body }));
}

export async function undoTagOperation(operationId: string): Promise<number> {
  return (
    await unwrap(api.POST('/tags/operations/{id}/undo', { params: { path: { id: operationId } } }))
  ).restored;
}

/** Tag colors by case-insensitive name, for colored tag chips (one shared query). */
export function useTagColors(): Map<string, TagColor> {
  const { data } = useQuery({
    ...allTagsQuery,
    select: (tags) =>
      new Map(tags.flatMap((tag) => (tag.color ? [[tagKey(tag.name), tag.color] as const] : []))),
  });
  return data ?? EMPTY_COLORS;
}
const EMPTY_COLORS = new Map<string, TagColor>();
