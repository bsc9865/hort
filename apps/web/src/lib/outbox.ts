import type { SyncChangesResponse, Tag } from '@hort/shared';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { desktop, isServerReachable, reportUnreachable, type SharedLink } from './desktop.js';
import {
  str,
  draftBookmark,
  draftCollection,
  findStored,
  insertBookmark,
  insertCockpitPart,
  insertCollection,
  insertTag,
  mergeFields,
  patchBookmark,
  patchStored,
  removeStored,
} from './offline-cache.js';

/**
 * Changes made in the desktop app while the server is out of reach (ADR 0086). They are kept on
 * disk, shown at once, and sent in order – each with its `Idempotency-Key`, so a request that
 * reached the server before the connection broke is not applied twice – when the server answers
 * again. Changes the server refuses (e.g. to something deleted meanwhile) are listed, not lost.
 */

export type OutboxEntity = 'bookmark' | 'tag' | 'collection' | 'tab' | 'group' | 'item' | 'cockpit';
export type OutboxAction = 'create' | 'update' | 'delete' | 'move';

export interface OutboxEntry {
  key: string;
  method: string;
  /** Below `/api`, with the query. */
  path: string;
  body: string | null;
  entity: OutboxEntity;
  action: OutboxAction;
  /** Title or name to show, if known. */
  name: string;
  attempts: number;
}

export interface NotApplied {
  key: string;
  entity: OutboxEntity;
  action: OutboxAction;
  name: string;
  /** The server's error code. */
  code: string;
}

export interface OutboxState {
  pending: OutboxEntry[];
  notApplied: NotApplied[];
}

const QUEUE_KEY = 'outbox';
const FAILED_KEY = 'outbox-failed';
const CURSOR_KEY = 'sync-cursor';
const FEED_EVERY_MS = 60_000;
const MAX_ATTEMPTS = 3;

let state: OutboxState = { pending: [], notApplied: [] };
let queryClient: QueryClient | null = null;
let flushing: Promise<void> | null = null;
let feedTimer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function set(next: OutboxState) {
  state = next;
  for (const listener of listeners) listener();
  void desktop.storage.setItem(QUEUE_KEY, JSON.stringify(state.pending));
  void desktop.storage.setItem(FAILED_KEY, JSON.stringify(state.notApplied));
}

export function useOutbox(): OutboxState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function dismissNotApplied(): void {
  set({ ...state, notApplied: [] });
}

// ---- which requests can wait ------------------------------------------------------------------

interface Route {
  method: string;
  pattern: RegExp;
  entity: OutboxEntity;
  action: OutboxAction;
}

const ID = '([^/?]+)';
const ROUTES: Route[] = [
  { method: 'POST', pattern: /^\/bookmarks$/, entity: 'bookmark', action: 'create' },
  { method: 'POST', pattern: /^\/notes$/, entity: 'bookmark', action: 'create' },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/bookmarks/${ID}$`),
    entity: 'bookmark',
    action: 'update',
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/bookmarks/${ID}$`),
    entity: 'bookmark',
    action: 'delete',
  },
  { method: 'POST', pattern: /^\/tags$/, entity: 'tag', action: 'create' },
  { method: 'PATCH', pattern: new RegExp(`^/tags/${ID}$`), entity: 'tag', action: 'update' },
  { method: 'POST', pattern: /^\/collections$/, entity: 'collection', action: 'create' },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/collections/${ID}$`),
    entity: 'collection',
    action: 'update',
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/collections/${ID}$`),
    entity: 'collection',
    action: 'delete',
  },
  { method: 'POST', pattern: /^\/dashboard\/tabs$/, entity: 'tab', action: 'create' },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/dashboard/tabs/${ID}$`),
    entity: 'tab',
    action: 'update',
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/dashboard/tabs/${ID}$`),
    entity: 'tab',
    action: 'delete',
  },
  { method: 'POST', pattern: /^\/dashboard\/groups$/, entity: 'group', action: 'create' },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/dashboard/groups/${ID}$`),
    entity: 'group',
    action: 'update',
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/dashboard/groups/${ID}$`),
    entity: 'group',
    action: 'delete',
  },
  { method: 'POST', pattern: /^\/dashboard\/items$/, entity: 'item', action: 'create' },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/dashboard/items/${ID}$`),
    entity: 'item',
    action: 'update',
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/dashboard/items/${ID}$`),
    entity: 'item',
    action: 'delete',
  },
  // Moves: the cockpit already shows the new order (use-cockpit-moves.ts).
  { method: 'PUT', pattern: /^\/dashboard\/tabs\/order$/, entity: 'cockpit', action: 'move' },
  {
    method: 'PUT',
    pattern: new RegExp(`^/dashboard/tabs/${ID}/layout$`),
    entity: 'cockpit',
    action: 'move',
  },
  {
    method: 'PUT',
    pattern: new RegExp(`^/dashboard/groups/${ID}/items$`),
    entity: 'cockpit',
    action: 'move',
  },
];

/** The route a request can wait on, with the id from its path; undefined = needs the server. */
export function offlineRoute(
  method: string,
  path: string,
): { route: Route; id: string } | undefined {
  const bare = path.split('?')[0] ?? path;
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(bare);
    if (match) return { route, id: match[1] ?? '' };
  }
  return undefined;
}

// ---- answering locally ----------------------------------------------------------------------

type Json = Record<string, unknown>;

/** Changes the stored data as the server would and returns its answer (status and body). */
export function applyLocally(
  client: QueryClient,
  route: Route,
  id: string,
  path: string,
  body: Json,
): { status: number; data: unknown } {
  const { entity, action } = route;
  if (action === 'create') {
    const newId = String(body.id);
    if (entity === 'bookmark') {
      const bookmark = draftBookmark(newId, body, path.startsWith('/notes'));
      insertBookmark(
        client,
        bookmark,
        Array.isArray(body.collectionIds) ? (body.collectionIds as string[]) : [],
      );
      return { status: 201, data: bookmark };
    }
    if (entity === 'tag') {
      const tag = {
        id: newId,
        name: str(body.name),
        parentId: typeof body.parentId === 'string' ? body.parentId : null,
        color: (body.color ?? null) as Tag['color'],
        count: 0,
      };
      insertTag(client, tag);
      return { status: 201, data: tag };
    }
    if (entity === 'collection') {
      const collection = draftCollection(client, newId, body);
      insertCollection(client, collection);
      return { status: 201, data: collection };
    }
    return {
      status: 201,
      data: insertCockpitPart(client, entity as 'tab' | 'group' | 'item', newId, body),
    };
  }
  if (action === 'update') {
    const merged = patchStored(client, id, (object) =>
      entity === 'bookmark' ? patchBookmark(client, object, body) : mergeFields(object, body),
    );
    return { status: 200, data: merged ?? { id, ...body } };
  }
  if (action === 'delete') {
    removeStored(client, id);
    if (entity === 'collection') return { status: 200, data: { collectionsDeleted: 1 } };
    return { status: 204, data: null };
  }
  // Moves answer with what is shown already.
  if (path === '/dashboard/tabs/order')
    return { status: 200, data: client.getQueryData(['dashboard']) };
  return { status: 200, data: findStored(client, id) ?? {} };
}

function describe(client: QueryClient, route: Route, id: string, body: Json): string {
  for (const field of ['title', 'name', 'url']) {
    if (typeof body[field] === 'string' && body[field] !== '') return body[field];
  }
  if (!id) return '';
  const known = findStored(client, id);
  if (!known) return '';
  if (route.entity === 'item' && typeof known.bookmark === 'object' && known.bookmark !== null) {
    return str((known.bookmark as Json).title);
  }
  return str(known.title) || str(known.name);
}

// ---- the fetch the desktop app uses ---------------------------------------------------------

const json = (status: number, data: unknown) =>
  new Response(status === 204 || data === null ? null : JSON.stringify(data), {
    status,
    headers: data === null ? {} : { 'content-type': 'application/json' },
  });

/**
 * `fetch` for the API client in the desktop app: changing requests get an `Idempotency-Key`;
 * those that can wait are queued while the server is out of reach (or while earlier changes
 * still wait, to keep their order) and answered locally.
 */
export async function desktopFetch(request: Request): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return globalThis.fetch(request);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '') + url.search;
  const found = queryClient ? offlineRoute(method, path) : undefined;
  const key = crypto.randomUUID();
  const headers = new Headers(request.headers);
  headers.set('idempotency-key', key);
  // Everything else (uploads and imports too) goes out untouched, just with the key.
  if (!found || !queryClient) return globalThis.fetch(new Request(request, { headers }));

  // The requests that can wait all send JSON.
  let text = request.body === null ? null : await request.text();
  if (found.route.action === 'create' && text) {
    const body = JSON.parse(text) as Json;
    // An own id, so the new thing can be referred to before the server has seen it.
    if (typeof body.id !== 'string') text = JSON.stringify({ ...body, id: crypto.randomUUID() });
  }
  const send = () =>
    globalThis.fetch(
      new Request(request.url, {
        method,
        headers,
        body: text,
        credentials: request.credentials,
        signal: request.signal,
      }),
    );

  if (state.pending.length === 0 && isServerReachable()) {
    try {
      const response = await send();
      if (response.headers.get('x-hort-desktop') !== 'offline') return response;
      reportUnreachable();
    } catch {
      // The server did not answer: maybe it got the request, maybe not – the key decides.
    }
  }
  const body = text ? (JSON.parse(text) as Json) : {};
  const answer = applyLocally(queryClient, found.route, found.id, path, body);
  set({
    ...state,
    pending: [
      ...state.pending,
      {
        key,
        method,
        path,
        body: text,
        entity: found.route.entity,
        action: found.route.action,
        name: describe(queryClient, found.route, found.id, body),
        attempts: 0,
      },
    ],
  });
  if (isServerReachable()) void flushOutbox();
  return json(answer.status, answer.data);
}

// ---- sending what waited --------------------------------------------------------------------

async function errorCode(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { code?: string } };
    return body.error?.code ?? `HTTP_${String(response.status)}`;
  } catch {
    return `HTTP_${String(response.status)}`;
  }
}

/** Sends the waiting changes in order; stops at the first one the server cannot take yet. */
export function flushOutbox(): Promise<void> {
  if (flushing) return flushing;
  // Reset in a later tick: a run with nothing to send finishes before this assignment.
  flushing = sendWaiting().finally(() => {
    flushing = null;
  });
  return flushing;
}

async function sendWaiting(): Promise<void> {
  let sent = false;
  try {
    while (state.pending[0]) {
      const entry = state.pending[0];
      let response: Response;
      try {
        response = await globalThis.fetch(`${globalThis.location.origin}/api${entry.path}`, {
          method: entry.method,
          headers: {
            'idempotency-key': entry.key,
            ...(entry.body === null ? {} : { 'content-type': 'application/json' }),
          },
          body: entry.body,
          credentials: 'same-origin',
        });
      } catch {
        return;
      }
      const desktopReason = response.headers.get('x-hort-desktop');
      if (desktopReason !== null) {
        if (desktopReason === 'offline') reportUnreachable();
        return;
      }
      const [, ...rest] = state.pending;
      if (response.ok) {
        sent = true;
        set({ ...state, pending: rest });
        continue;
      }
      if (response.status >= 500 && entry.attempts + 1 < MAX_ATTEMPTS) {
        set({ ...state, pending: [{ ...entry, attempts: entry.attempts + 1 }, ...rest] });
        return;
      }
      // Refused for good (e.g. deleted meanwhile): listed so the person knows.
      sent = true;
      const code = await errorCode(response);
      set({
        pending: rest,
        notApplied: [
          ...state.notApplied,
          { key: entry.key, entity: entry.entity, action: entry.action, name: entry.name, code },
        ],
      });
    }
  } finally {
    // Everything again from the server: the local answers were only stand-ins.
    if (sent && state.pending.length === 0 && queryClient) await queryClient.invalidateQueries();
  }
}

// ---- changes made elsewhere -----------------------------------------------------------------

const AFFECTED: Record<string, QueryKey[]> = {
  bookmark: [['bookmarks'], ['dashboard']],
  tag: [['tags'], ['bookmarks']],
  collection: [['collections'], ['bookmarks']],
  dashboardTab: [['dashboard']],
  dashboardGroup: [['dashboard']],
  dashboardItem: [['dashboard'], ['bookmarks']],
};

/**
 * Reads the change feed (ADR 0086) from the stored cursor and reloads what changed elsewhere
 * (the browser, the extension, another computer).
 */
export async function readChangeFeed(): Promise<void> {
  if (!queryClient || state.pending.length > 0 || !isServerReachable()) return;
  const stored = await desktop.storage.getItem(CURSOR_KEY);
  const origin = `${globalThis.location.origin}/api`;
  if (stored === null) {
    const response = await globalThis.fetch(`${origin}/sync/cursor`, {
      credentials: 'same-origin',
    });
    if (response.ok) {
      const { cursor } = (await response.json()) as { cursor: number };
      await desktop.storage.setItem(CURSOR_KEY, String(cursor));
    }
    return;
  }
  let cursor = Number(stored);
  const changed = new Set<string>();
  for (;;) {
    const response = await globalThis.fetch(
      `${origin}/sync/changes?since=${String(cursor)}&limit=500`,
      {
        credentials: 'same-origin',
      },
    );
    if (response.status === 410) {
      await desktop.storage.removeItem(CURSOR_KEY);
      await queryClient.invalidateQueries();
      return;
    }
    if (!response.ok || response.headers.get('x-hort-desktop') !== null) return;
    const page = (await response.json()) as SyncChangesResponse;
    for (const change of page.changes) changed.add(change.entity);
    cursor = page.cursor;
    if (!page.hasMore) break;
  }
  await desktop.storage.setItem(CURSOR_KEY, String(cursor));
  const keys = new Map<string, QueryKey>();
  for (const entity of changed)
    for (const key of AFFECTED[entity] ?? []) keys.set(JSON.stringify(key), key);
  for (const queryKey of keys.values()) await queryClient.invalidateQueries({ queryKey });
}

/**
 * Takes over the links the iPhone share extension kept (ADR 0087): they join the queue as the
 * `POST /bookmarks` the extension tried, with its key, so a link that did reach the server is
 * not saved twice.
 */
export async function adoptSharedLinks(): Promise<void> {
  let links: SharedLink[];
  try {
    links = await desktop.takeSharedLinks();
  } catch (error) {
    console.warn('Shared links could not be read', error);
    return;
  }
  // An app without the command (older desktop build) answers nothing.
  if (!Array.isArray(links) || links.length === 0) return;
  const entries: OutboxEntry[] = links.map((link) => ({
    key: link.key,
    method: 'POST',
    path: '/bookmarks',
    body: JSON.stringify({
      id: link.id,
      url: link.url,
      source: 'share',
      ...(link.title ? { title: link.title } : {}),
      ...(link.tags.length > 0 ? { tags: link.tags } : {}),
    }),
    entity: 'bookmark',
    action: 'create',
    name: link.title || link.url,
    attempts: 0,
  }));
  set({ ...state, pending: [...state.pending, ...entries] });
}

/** Loads the waiting changes and starts sending them; called once at the app's start. */
export async function startOutbox(client: QueryClient): Promise<void> {
  queryClient = client;
  const parse = <T>(text: string | null): T[] => {
    try {
      const value: unknown = text ? JSON.parse(text) : [];
      return Array.isArray(value) ? (value as T[]) : [];
    } catch {
      return [];
    }
  };
  const [pending, failed] = await Promise.all([
    desktop.storage.getItem(QUEUE_KEY),
    desktop.storage.getItem(FAILED_KEY),
  ]);
  state = { pending: parse<OutboxEntry>(pending), notApplied: parse<NotApplied>(failed) };
  for (const listener of listeners) listener();
  await adoptSharedLinks();
  void flushOutbox().then(readChangeFeed);
  feedTimer ??= setInterval(() => void readChangeFeed(), FEED_EVERY_MS);
  // Back from sharing a link (iPhone): pick it up and send it.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    void adoptSharedLinks().then(() => (isServerReachable() ? flushOutbox() : undefined));
  });
}

/** For tests. */
export function resetOutbox(): void {
  state = { pending: [], notApplied: [] };
  queryClient = null;
  flushing = null;
  if (feedTimer) clearInterval(feedTimer);
  feedTimer = null;
}
