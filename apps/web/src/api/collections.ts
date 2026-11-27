import type {
  CollectionSummary,
  CreateCollectionRequest,
  DeleteCollectionResponse,
  UpdateCollectionRequest,
} from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const collectionKeys = { all: ['collections'] as const };

/** All collections, depth-first with paths. */
export const collectionsQuery = queryOptions({
  queryKey: collectionKeys.all,
  queryFn: async (): Promise<CollectionSummary[]> => (await unwrap(api.GET('/collections'))).items,
});

/** Smart lists (ADR 0044) show search results: no bookmarks or sub-collections go into them. */
export const isSmartList = (collection: CollectionSummary) => collection.smartQuery !== null;

const path = (id: string) => ({ params: { path: { id } } });

export const collectionApi = {
  create: (body: CreateCollectionRequest): Promise<CollectionSummary> =>
    unwrap(api.POST('/collections', { body: { ...omitUndefined(body), name: body.name } })),
  update: (id: string, body: UpdateCollectionRequest): Promise<CollectionSummary> =>
    unwrap(api.PATCH('/collections/{id}', { ...path(id), body: omitUndefined(body) })),
  remove: (id: string): Promise<DeleteCollectionResponse> =>
    unwrap(api.DELETE('/collections/{id}', path(id))),
};
