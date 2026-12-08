import type {
  Bookmark,
  CollectionSummary,
  Dashboard,
  DashboardGroup,
  DashboardItem,
  DashboardTab,
  Tag,
} from '@hort/shared';
import type { QueryClient } from '@tanstack/react-query';

/**
 * What the desktop app shows for a change it could not send yet (ADR 0086): the stored data is
 * changed the way the server would change it, and the request gets the answer the server would
 * give. Once the change has reached the server, everything is loaded again, so small
 * differences (counts, server-made fields) are corrected then.
 */

type Json = Record<string, unknown>;
/** A string field of a request body, or '' when it is missing or not a string. */
export const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const REMOVED = Symbol('removed');

/**
 * Rebuilds `value` with `fn` applied to every object, parents before their children; `fn`
 * returning null drops the object from its array. Unchanged parts keep their identity.
 */
export function mapDeep(value: unknown, fn: (object: Json) => Json | null): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const out: unknown[] = [];
    for (const item of value) {
      const next = mapDeep(item, fn);
      if (next !== item) changed = true;
      if (next !== REMOVED) out.push(next);
    }
    return changed ? out : value;
  }
  if (!isObject(value)) return value;
  const self = fn(value);
  if (self === null) return REMOVED;
  let changed = self !== value;
  const copy: Json = {};
  for (const [key, child] of Object.entries(self)) {
    const next = mapDeep(child, fn);
    if (next !== child) changed = true;
    copy[key] = next === REMOVED ? null : next;
  }
  return changed ? copy : value;
}

/** Applies `fn` to every stored query. */
function everywhere(queryClient: QueryClient, fn: (object: Json) => Json | null): void {
  for (const [key, data] of queryClient.getQueriesData({})) {
    if (data === undefined) continue;
    const next = mapDeep(data, fn);
    if (next !== data && next !== REMOVED) queryClient.setQueryData(key, next);
  }
}

/** The first stored object with this id that `accept` takes (e.g. a bookmark, not a link). */
export function findStored(
  queryClient: QueryClient,
  id: string,
  accept: (object: Json) => boolean = () => true,
): Json | undefined {
  let found: Json | undefined;
  for (const [, data] of queryClient.getQueriesData({})) {
    mapDeep(data, (object) => {
      if (!found && object.id === id && accept(object)) found = object;
      return object;
    });
    if (found) break;
  }
  return found;
}

const isBookmark = (object: Json) => 'url' in object && 'tags' in object && 'readState' in object;

/** Merges a change into every stored copy of the thing with this id and returns one copy. */
export function patchStored(
  queryClient: QueryClient,
  id: string,
  change: (object: Json) => Json,
): Json | undefined {
  let merged: Json | undefined;
  everywhere(queryClient, (object) => {
    if (object.id !== id) return object;
    const next = change(object);
    merged ??= next;
    return next;
  });
  return merged;
}

/** Plain fields of a PATCH body that the stored object has, copied over. */
export function mergeFields(object: Json, body: Json): Json {
  const next = { ...object };
  for (const [key, value] of Object.entries(body)) {
    if (key in object && (value === null || typeof value !== 'object' || Array.isArray(value))) {
      next[key] = value;
    }
  }
  return next;
}

/** Removes the thing with this id from every stored list (and links pointing at it). */
export function removeStored(queryClient: QueryClient, id: string): void {
  everywhere(queryClient, (object) => {
    if (object.id === id) return null;
    const bookmark = object.bookmark;
    if (isObject(bookmark) && bookmark.id === id) return null;
    return object;
  });
}

// ---- new things -----------------------------------------------------------------------------

const now = () => new Date().toISOString();

export function draftBookmark(id: string, body: Json, note = false): Bookmark {
  const url = note ? `hort:note/${id}` : str(body.url);
  const tags = Array.isArray(body.tags) ? (body.tags as string[]) : [];
  return {
    id,
    url,
    title: typeof body.title === 'string' ? body.title : '',
    description: typeof body.description === 'string' ? body.description : '',
    note: typeof body.note === 'string' ? body.note : '',
    type: note ? 'note' : 'link',
    status: body.status === 'catalog' ? 'catalog' : 'active',
    readState: 'unread',
    pinned: false,
    source: 'web',
    faviconUrl: null,
    previewImageUrl: null,
    metadataState: note ? 'done' : 'pending',
    tags: [...tags].sort((a, b) => a.localeCompare(b)),
    suggestedTags: [],
    collectionPaths: [],
    collections: [],
    cockpitPlacements: [],
    linkCheck: null,
    archive: null,
    readProgress: null,
    openCount: 0,
    lastOpenedAt: null,
    trashedAt: null,
    remindAt: typeof body.remindAt === 'string' ? body.remindAt : null,
    file: null,
    summary: null,
    watch: null,
    createdAt: now(),
    updatedAt: now(),
  };
}

interface ListPage {
  items: unknown[];
}
interface ListData {
  pages: ListPage[];
}

/** A new bookmark goes to the top of the plain library listing (and its collections' lists). */
export function insertBookmark(
  queryClient: QueryClient,
  bookmark: Bookmark,
  collectionIds: string[],
) {
  for (const [key, data] of queryClient.getQueriesData<ListData>({
    queryKey: ['bookmarks', 'list'],
  })) {
    // ['bookmarks', 'list', view, collectionId, q, similarTo]
    const [, , view, collectionId, q, similarTo] = key as string[];
    if (!data?.pages[0] || q || similarTo) continue;
    if (view !== (bookmark.status === 'catalog' ? 'catalog' : 'library')) continue;
    if (collectionId && !collectionIds.includes(collectionId)) continue;
    const [first, ...rest] = data.pages;
    queryClient.setQueryData(key, {
      ...data,
      pages: [{ ...first, items: [bookmark, ...first.items] }, ...rest],
    });
  }
}

export function insertTag(queryClient: QueryClient, tag: Tag) {
  for (const [key, data] of queryClient.getQueriesData<{ items: Tag[] }>({ queryKey: ['tags'] })) {
    if (!data || !Array.isArray(data.items)) continue;
    queryClient.setQueryData(key, { ...data, items: [...data.items, tag] });
  }
}

export function draftCollection(
  queryClient: QueryClient,
  id: string,
  body: Json,
): CollectionSummary {
  const parentId = typeof body.parentId === 'string' ? body.parentId : null;
  const name = str(body.name);
  const parent = parentId
    ? (findStored(queryClient, parentId, (o) => 'path' in o && 'memberCount' in o) as
        CollectionSummary | undefined)
    : undefined;
  return {
    id,
    parentId,
    name,
    path: parent ? `${parent.path} / ${name}` : name,
    memberCount: 0,
    color: (body.color as CollectionSummary['color'] | undefined) ?? null,
    icon: typeof body.icon === 'string' ? body.icon : null,
    bookmarkCount: 0,
    smartQuery: typeof body.smartQuery === 'string' ? body.smartQuery : null,
  };
}

export function insertCollection(queryClient: QueryClient, collection: CollectionSummary) {
  queryClient.setQueryData<{ items: CollectionSummary[] }>(['collections'], (data) => {
    if (!data) return data;
    const items = [...data.items];
    // After the parent's last descendant, like the server's depth-first order.
    let at = items.length;
    if (collection.parentId) {
      const parent = items.findIndex((c) => c.id === collection.parentId);
      if (parent >= 0) {
        const prefix = `${items[parent]?.path ?? ''} / `;
        at = parent + 1;
        while (at < items.length && (items[at]?.path ?? '').startsWith(prefix)) at += 1;
      }
    }
    items.splice(at, 0, collection);
    return { ...data, items };
  });
}

/** New cockpit parts are added to the stored cockpit; returns what the server would answer. */
export function insertCockpitPart(
  queryClient: QueryClient,
  kind: 'tab' | 'group' | 'item',
  id: string,
  body: Json,
): DashboardTab | DashboardGroup | DashboardItem {
  const dashboard = queryClient.getQueryData<Dashboard>(['dashboard']);
  const color = (body.color as DashboardTab['color'] | undefined) ?? null;
  if (kind === 'tab') {
    const tab: DashboardTab = {
      id,
      name: str(body.name),
      color,
      columns: typeof body.columns === 'number' ? body.columns : 3,
      groups: [],
    };
    if (dashboard)
      queryClient.setQueryData(['dashboard'], { ...dashboard, tabs: [...dashboard.tabs, tab] });
    return tab;
  }
  if (kind === 'group') {
    const tabId = str(body.tabId);
    const tab = dashboard?.tabs.find((t) => t.id === tabId);
    const group: DashboardGroup = {
      id,
      tabId,
      name: str(body.name),
      color,
      column: Math.min(typeof body.column === 'number' ? body.column : 1, tab?.columns ?? 6),
      sortMode: 'manual',
      items: [],
    };
    if (dashboard) {
      queryClient.setQueryData(['dashboard'], {
        ...dashboard,
        tabs: dashboard.tabs.map((t) =>
          t.id === tabId ? { ...t, groups: [...t.groups, group] } : t,
        ),
      });
    }
    return group;
  }
  const groupId = str(body.groupId);
  const bookmarkId = typeof body.bookmarkId === 'string' ? body.bookmarkId : null;
  const known = bookmarkId
    ? (findStored(queryClient, bookmarkId, isBookmark) as Bookmark | undefined)
    : undefined;
  const item: DashboardItem = {
    id,
    color: null,
    bookmark: {
      id: bookmarkId ?? crypto.randomUUID(),
      url: known?.url ?? str(body.url),
      title: known?.title ?? (typeof body.title === 'string' ? body.title : ''),
      faviconUrl: known?.faviconUrl ?? null,
    },
  };
  if (dashboard) {
    queryClient.setQueryData(['dashboard'], {
      ...dashboard,
      tabs: dashboard.tabs.map((t) => ({
        ...t,
        groups: t.groups.map((g) => (g.id === groupId ? { ...g, items: [...g.items, item] } : g)),
      })),
    });
  }
  return item;
}

/** A bookmark change as the server would apply it (tags and collections included). */
export function patchBookmark(queryClient: QueryClient, object: Json, body: Json): Json {
  const next = mergeFields(object, body);
  // Links in the cockpit carry only id, url, title and favicon.
  if (!isBookmark(object)) return next;
  if (Array.isArray(body.tags)) {
    next.tags = [...(body.tags as string[])].sort((a, b) => a.localeCompare(b));
  }
  if (Array.isArray(body.collectionIds)) {
    const collections = (body.collectionIds as string[]).flatMap((cid) => {
      const found = findStored(queryClient, cid, (o) => 'path' in o && 'memberCount' in o) as
        CollectionSummary | undefined;
      return found ? [{ id: found.id, path: found.path }] : [];
    });
    collections.sort((a, b) => a.path.localeCompare(b.path));
    next.collections = collections;
    next.collectionPaths = collections.map((c) => c.path);
  }
  next.updatedAt = now();
  return next;
}

export { isBookmark };
