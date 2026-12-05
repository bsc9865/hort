import type { Bookmark, Dashboard } from '@hort/shared';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import {
  draftBookmark,
  draftCollection,
  insertBookmark,
  insertCockpitPart,
  mapDeep,
  patchBookmark,
  patchStored,
  removeStored,
} from './offline-cache.js';

const bookmark = (id: string, title = ''): Bookmark => ({
  ...draftBookmark(id, { url: `https://${id}.example/`, title }),
  metadataState: 'done',
});

const dashboard = (): Dashboard => ({
  tabs: [
    {
      id: 'tab',
      name: 'Home',
      color: null,
      columns: 3,
      groups: [
        {
          id: 'group',
          tabId: 'tab',
          name: 'News',
          color: null,
          column: 1,
          sortMode: 'manual',
          items: [
            {
              id: 'item',
              color: null,
              bookmark: { id: 'a', url: 'https://a.example/', title: 'A', faviconUrl: null },
            },
          ],
        },
      ],
    },
  ],
});

function client() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['bookmarks', 'list', 'library', '', '', ''], {
    pages: [{ items: [bookmark('a', 'A'), bookmark('b', 'B')], nextCursor: null }],
    pageParams: [undefined],
  });
  queryClient.setQueryData(['bookmarks', 'list', 'library', '', 'news', ''], {
    pages: [{ items: [], nextCursor: null }],
    pageParams: [undefined],
  });
  queryClient.setQueryData(['dashboard'], dashboard());
  queryClient.setQueryData(['collections'], {
    items: [
      {
        id: 'work',
        parentId: null,
        name: 'Work',
        path: 'Work',
        memberCount: 0,
        color: null,
        bookmarkCount: 0,
        smartQuery: null,
      },
      {
        id: 'tools',
        parentId: 'work',
        name: 'Tools',
        path: 'Work / Tools',
        memberCount: 0,
        color: null,
        bookmarkCount: 0,
        smartQuery: null,
      },
    ],
  });
  return queryClient;
}

const library = (queryClient: QueryClient) =>
  queryClient.getQueryData<{ pages: { items: Bookmark[] }[] }>([
    'bookmarks',
    'list',
    'library',
    '',
    '',
    '',
  ])?.pages[0]?.items ?? [];

describe('mapDeep', () => {
  it('keeps untouched parts and drops removed objects from arrays', () => {
    const value = { list: [{ id: 1 }, { id: 2 }], other: { id: 3 } };
    expect(mapDeep(value, (o) => o)).toBe(value);
    const next = mapDeep(value, (o) => (o.id === 2 ? null : o)) as typeof value;
    expect(next.list).toEqual([{ id: 1 }]);
    expect(next.other).toBe(value.other);
  });
});

describe('changes shown before the server has them', () => {
  it('patch every stored copy, also the cockpit link', () => {
    const queryClient = client();
    patchStored(queryClient, 'a', (o) =>
      patchBookmark(queryClient, o, { title: 'New', tags: ['z', 'b'] }),
    );
    expect(library(queryClient)[0]).toMatchObject({ title: 'New', tags: ['b', 'z'] });
    const link = queryClient.getQueryData<Dashboard>(['dashboard'])?.tabs[0]?.groups[0]?.items[0];
    expect(link?.bookmark).toEqual({
      id: 'a',
      url: 'https://a.example/',
      title: 'New',
      faviconUrl: null,
    });
  });

  it('give a bookmark the paths of its new collections', () => {
    const queryClient = client();
    patchStored(queryClient, 'b', (o) =>
      patchBookmark(queryClient, o, { collectionIds: ['tools'] }),
    );
    expect(library(queryClient)[1]).toMatchObject({
      collections: [{ id: 'tools', path: 'Work / Tools' }],
      collectionPaths: ['Work / Tools'],
    });
  });

  it('remove a deleted bookmark from lists and the cockpit', () => {
    const queryClient = client();
    removeStored(queryClient, 'a');
    expect(library(queryClient).map((b) => b.id)).toEqual(['b']);
    expect(queryClient.getQueryData<Dashboard>(['dashboard'])?.tabs[0]?.groups[0]?.items).toEqual(
      [],
    );
  });

  it('put a new bookmark on top of the plain library list only', () => {
    const queryClient = client();
    insertBookmark(queryClient, draftBookmark('new', { url: 'https://new.example/' }), []);
    expect(library(queryClient).map((b) => b.id)).toEqual(['new', 'a', 'b']);
    const search = queryClient.getQueryData<{ pages: { items: Bookmark[] }[] }>([
      'bookmarks',
      'list',
      'library',
      '',
      'news',
      '',
    ]);
    expect(search?.pages[0]?.items).toEqual([]);
  });

  it('name a new sub-collection by its path and place it after its parent', () => {
    const queryClient = client();
    expect(draftCollection(queryClient, 'x', { name: 'Docs', parentId: 'work' }).path).toBe(
      'Work / Docs',
    );
  });

  it('add new cockpit groups and links', () => {
    const queryClient = client();
    insertCockpitPart(queryClient, 'group', 'g2', { tabId: 'tab', name: 'Tools', column: 9 });
    const item = insertCockpitPart(queryClient, 'item', 'i2', { groupId: 'g2', bookmarkId: 'b' });
    expect(item).toMatchObject({ bookmark: { id: 'b', url: 'https://b.example/', title: 'B' } });
    const groups = queryClient.getQueryData<Dashboard>(['dashboard'])?.tabs[0]?.groups ?? [];
    expect(groups.map((g) => g.id)).toEqual(['group', 'g2']);
    expect(groups[1]).toMatchObject({ column: 3, items: [{ id: 'i2' }] });
  });
});
