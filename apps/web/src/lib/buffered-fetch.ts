/**
 * A fetch that hands every request body to the app as finished bytes. WebKit passes a
 * streamed body – what `FormData` with a file or a copied `Request` become – to the app's
 * `hort://` protocol empty, so imports and uploads reached the server without their file.
 * Only the app's own `/api` requests are touched; `page` is the app's address.
 */
export function bufferedFetch(original: typeof fetch, page: string): typeof fetch {
  const app = new URL(page);
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const own =
      url.protocol === app.protocol && url.host === app.host && url.pathname.startsWith('/api');
    if (!own || request.body === null) return original(request);
    const body = await request.arrayBuffer();
    return original(request.url, {
      method: request.method,
      headers: request.headers,
      body,
      credentials: request.credentials,
      redirect: request.redirect,
      signal: request.signal,
    });
  };
}
