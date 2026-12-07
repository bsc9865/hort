import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { vi } from 'vitest';

export function renderWithQuery(ui: ReactElement): RenderResult {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // Components may render router links; a memory router gives them a context without pages.
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return render(
    <QueryClientProvider client={client}>
      <RouterContextProvider router={router}>{ui}</RouterContextProvider>
    </QueryClientProvider>,
  );
}

/** Stubs `fetch` with a JSON response and returns the mock for assertions. */
export function mockFetchJson(status: number, body: unknown) {
  const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export async function requestBody(fetchMock: ReturnType<typeof mockFetchJson>): Promise<unknown> {
  const input = fetchMock.mock.calls[0]?.[0];
  if (!(input instanceof Request)) throw new Error('Expected fetch to be called with a Request');
  return input.json();
}

type RouteHandler = (
  request: Request,
) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;

/** Stubs `fetch` and dispatches by "METHOD /path"; unknown routes answer 404. */
export function mockFetchRoutes(routes: Record<string, RouteHandler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input);
    const key = `${request.method} ${new URL(request.url).pathname}`;
    const handler = routes[key];
    const { status, body } = handler
      ? await handler(request)
      : { status: 404, body: { error: { code: 'NOT_FOUND', message: key } } };
    // A 204 response must not have a body.
    return new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
