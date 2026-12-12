import type {
  CreateGroupRequest,
  CreateItemRequest,
  CreateTabRequest,
  Dashboard,
  FromCollectionsResponse,
  UpdateGroupRequest,
  UpdateItemRequest,
  UpdateTabRequest,
} from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const dashboardKeys = { all: ['dashboard'] as const };

export const dashboardQuery = queryOptions({
  queryKey: dashboardKeys.all,
  queryFn: (): Promise<Dashboard> => unwrap(api.GET('/dashboard')),
});

const path = (id: string) => ({ params: { path: { id } } });

export const dashboardApi = {
  createTab: (body: CreateTabRequest) =>
    unwrap(api.POST('/dashboard/tabs', { body: { ...omitUndefined(body), name: body.name } })),
  updateTab: (id: string, body: UpdateTabRequest) =>
    unwrap(api.PATCH('/dashboard/tabs/{id}', { ...path(id), body: omitUndefined(body) })),
  deleteTab: async (id: string) => {
    await unwrap(api.DELETE('/dashboard/tabs/{id}', path(id)));
  },
  createGroup: (body: CreateGroupRequest) =>
    unwrap(
      api.POST('/dashboard/groups', {
        body: { ...omitUndefined(body), tabId: body.tabId, name: body.name },
      }),
    ),
  updateGroup: (id: string, body: UpdateGroupRequest) =>
    unwrap(api.PATCH('/dashboard/groups/{id}', { ...path(id), body: omitUndefined(body) })),
  deleteGroup: async (id: string) => {
    await unwrap(api.DELETE('/dashboard/groups/{id}', path(id)));
  },
  createItem: (body: CreateItemRequest) =>
    unwrap(
      api.POST('/dashboard/items', {
        body:
          'bookmarkId' in body
            ? { groupId: body.groupId, bookmarkId: body.bookmarkId }
            : {
                groupId: body.groupId,
                url: body.url,
                ...(body.title !== undefined ? { title: body.title } : {}),
              },
      }),
    ),
  updateItem: (id: string, body: UpdateItemRequest) =>
    unwrap(api.PATCH('/dashboard/items/{id}', { ...path(id), body: omitUndefined(body) })),
  deleteItem: async (id: string) => {
    await unwrap(api.DELETE('/dashboard/items/{id}', path(id)));
  },
  reorderTabs: (tabIds: string[]) => unwrap(api.PUT('/dashboard/tabs/order', { body: { tabIds } })),
  setTabLayout: (tabId: string, columns: string[][]) =>
    unwrap(api.PUT('/dashboard/tabs/{id}/layout', { ...path(tabId), body: { columns } })),
  setGroupItems: (groupId: string, itemIds: string[]) =>
    unwrap(api.PUT('/dashboard/groups/{id}/items', { ...path(groupId), body: { itemIds } })),
  fromCollections: (
    collectionIds: string[],
    options: { oneTab?: string; looseGroupName: string },
  ): Promise<FromCollectionsResponse> =>
    unwrap(
      api.POST('/dashboard/from-collections', {
        body:
          options.oneTab === undefined
            ? { collectionIds, looseGroupName: options.looseGroupName }
            : { collectionIds, mode: 'oneTab', tabName: options.oneTab },
      }),
    ),
};
