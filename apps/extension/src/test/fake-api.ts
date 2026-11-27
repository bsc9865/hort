import { bookmarkSchema, type Bookmark } from '@hort/shared';
import { vi } from 'vitest';

export interface Call {
  method: string;
  path: string;
  headers: Headers;
  body: unknown;
}

type Handler = (call: Call) => { status: number; body?: unknown };

/** A fetch stand-in that dispatches by "METHOD /path" (path relative to /api, with query). */
export function fakeFetch(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace(/^\/api/, '') + url.search,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const key = `${call.method} ${call.path.split('?')[0] ?? ''}`;
    const handler = routes[key];
    const { status, body } = handler
      ? handler(call)
      : { status: 404, body: { error: { code: 'NOT_FOUND', message: key } } };
    return Promise.resolve(
      new Response(status === 204 ? null : JSON.stringify(body ?? null), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

/** A valid bookmark (checked against the shared schema). */
export const sampleBookmark = (overrides: Partial<Bookmark> = {}): Bookmark =>
  bookmarkSchema.parse({
    id: 'b1',
    url: 'https://example.org/page',
    title: 'Example page',
    description: '',
    note: '',
    type: 'link',
    status: 'active',
    readState: 'unread',
    pinned: false,
    faviconUrl: null,
    previewImageUrl: null,
    metadataState: 'done',
    source: 'extension',
    tags: [],
    collectionPaths: [],
    collections: [],
    cockpitPlacements: [],
    linkCheck: null,
    archive: null,
    readProgress: null,
    createdAt: '2026-03-04T10:00:00.000Z',
    updatedAt: '2026-03-04T10:00:00.000Z',
    lastOpenedAt: null,
    openCount: 0,
    trashedAt: null,
    ...overrides,
  });
