import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  reachable: true,
  reportUnreachable: vi.fn(),
  shared: [] as { key: string; id: string; url: string; title: string; tags: string[] }[],
}));
vi.mock('./desktop.js', () => ({
  desktop: {
    takeSharedLinks: () => Promise.resolve(fake.shared.splice(0)),
    storage: {
      getItem: (key: string) => Promise.resolve(fake.storage.get(key) ?? null),
      setItem: (key: string, value: string) => {
        fake.storage.set(key, value);
        return Promise.resolve();
      },
      removeItem: (key: string) => {
        fake.storage.delete(key);
        return Promise.resolve();
      },
    },
  },
  isServerReachable: () => fake.reachable,
  reportUnreachable: () => {
    fake.reachable = false;
    fake.reportUnreachable();
  },
}));

const { adoptSharedLinks, desktopFetch, flushOutbox, offlineRoute, resetOutbox, startOutbox } =
  await import('./outbox.js');

const origin = globalThis.location.origin;
const offline = () => new Response(null, { status: 503, headers: { 'x-hort-desktop': 'offline' } });
const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const request = (method: string, path: string, body?: unknown) =>
  new Request(`${origin}/api${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  });

let queryClient: QueryClient;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  fake.storage.clear();
  fake.storage.set('sync-cursor', '0');
  fake.reachable = true;
  fetchMock = vi.fn(() =>
    Promise.resolve(jsonResponse(200, { changes: [], cursor: 0, hasMore: false })),
  );
  vi.stubGlobal('fetch', fetchMock);
  queryClient = new QueryClient();
  queryClient.setQueryData(['tags', 'list'], { items: [] });
  await startOutbox(queryClient);
  await flushOutbox();
  fetchMock.mockClear();
});
afterEach(() => {
  resetOutbox();
  vi.unstubAllGlobals();
});

const pending = () =>
  JSON.parse(fake.storage.get('outbox') ?? '[]') as { key: string; path: string }[];
const keyOf = (call: unknown[]) => {
  const [input, init] = call as [Request | string, RequestInit | undefined];
  return input instanceof Request
    ? input.headers.get('idempotency-key')
    : new Headers(init?.headers).get('idempotency-key');
};

describe('offlineRoute', () => {
  it('knows which changes can wait', () => {
    expect(offlineRoute('PATCH', '/bookmarks/abc')).toMatchObject({ id: 'abc' });
    expect(offlineRoute('PUT', '/dashboard/groups/g/items')).toMatchObject({ id: 'g' });
    expect(offlineRoute('POST', '/imports')).toBeUndefined();
    expect(offlineRoute('DELETE', '/tags/x')).toBeUndefined();
  });
});

describe('desktopFetch (ADR 0086)', () => {
  it('sends changes straight away while the server answers, with a key', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, { id: 'x', name: 'news' }));
    const res = await desktopFetch(request('POST', '/tags', { name: 'news' }));
    expect(res.status).toBe(201);
    expect(keyOf(fetchMock.mock.calls[0] ?? [])).toMatch(/^[0-9a-f-]{36}$/);
    const sent = fetchMock.mock.calls[0]?.[0] as Request;
    const sentBody = JSON.parse(await sent.text()) as { name: string; id: unknown };
    expect(sentBody.name).toBe('news');
    // An own id, so the tag can be referred to before the server has seen it.
    expect(typeof sentBody.id).toBe('string');
    expect(pending()).toEqual([]);
  });

  it('keeps changes while the server is away and shows them at once', async () => {
    fetchMock.mockResolvedValueOnce(offline());
    const res = await desktopFetch(request('POST', '/tags', { name: 'news' }));
    expect(res.status).toBe(201);
    const tag = (await res.json()) as { id: string; name: string };
    expect(tag.name).toBe('news');
    expect(fake.reportUnreachable).toHaveBeenCalled();
    expect(queryClient.getQueryData(['tags', 'list'])).toEqual({
      items: [expect.objectContaining({ id: tag.id })],
    });
    expect(pending()).toHaveLength(1);

    // Later changes wait behind it, without trying the server.
    fetchMock.mockClear();
    await desktopFetch(request('PATCH', `/tags/${tag.id}`, { name: 'press' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pending()).toHaveLength(2);
  });

  it('sends what waited in order, with the same keys, when the server is back', async () => {
    fetchMock.mockResolvedValue(offline());
    await desktopFetch(request('POST', '/tags', { name: 'news' }));
    await desktopFetch(request('POST', '/tags', { name: 'press' }));
    const keys = pending().map((e) => e.key);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse(201, {}));
    fake.reachable = true;
    await flushOutbox();
    expect(fetchMock.mock.calls.map((call) => keyOf(call))).toEqual(keys);
    expect(pending()).toEqual([]);
  });

  it('lists changes the server refuses instead of losing them', async () => {
    fetchMock.mockResolvedValue(offline());
    await desktopFetch(request('PATCH', '/bookmarks/gone', { title: 'Renamed' }));
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'x' } }));
    fake.reachable = true;
    await flushOutbox();
    expect(pending()).toEqual([]);
    expect(JSON.parse(fake.storage.get('outbox-failed') ?? '[]')).toEqual([
      expect.objectContaining({
        entity: 'bookmark',
        action: 'update',
        name: 'Renamed',
        code: 'NOT_FOUND',
      }),
    ]);
  });

  it('passes uploads on untouched, with a key', async () => {
    const bytes = new Uint8Array([0, 255, 1, 128]);
    await desktopFetch(
      new Request(`${origin}/api/uploads`, {
        method: 'POST',
        body: bytes,
        headers: { 'content-type': 'application/octet-stream' },
      }),
    );
    const sent = fetchMock.mock.calls[0]?.[0] as Request;
    expect(sent.headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/);
    expect([...new Uint8Array(await sent.arrayBuffer())]).toEqual([0, 255, 1, 128]);
  });

  it('sends links kept by the iPhone share extension with their own key', async () => {
    fake.shared.push({
      key: 'share-key-1',
      id: 'shared-id',
      url: 'https://shared.example/',
      title: '',
      tags: ['news'],
    });
    await adoptSharedLinks();
    expect(pending()).toEqual([
      expect.objectContaining({ key: 'share-key-1', path: '/bookmarks' }),
    ]);
    fetchMock.mockResolvedValue(jsonResponse(201, {}));
    await flushOutbox();
    expect(keyOf(fetchMock.mock.calls[0] ?? [])).toBe('share-key-1');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({
      id: 'shared-id',
      url: 'https://shared.example/',
      source: 'share',
      tags: ['news'],
    });
    expect(pending()).toEqual([]);
  });

  it('leaves reading and changes that need the server alone', async () => {
    fetchMock.mockResolvedValueOnce(offline());
    const res = await desktopFetch(request('POST', '/imports', {}));
    expect(res.headers.get('x-hort-desktop')).toBe('offline');
    expect(pending()).toEqual([]);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { items: [] }));
    await desktopFetch(request('GET', '/tags'));
    expect(keyOf(fetchMock.mock.calls.at(-1) ?? [])).toBeNull();
  });
});
