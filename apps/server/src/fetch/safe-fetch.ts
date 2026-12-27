import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http, { type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import https from 'node:https';
import { isIP, Socket, type LookupFunction } from 'node:net';
import tls from 'node:tls';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { isBlockedAddress } from './ip.js';
import { connectThrough, proxiedTargetAllowed, proxyAuthorization, proxyFor } from './proxy.js';

export const USER_AGENT =
  'Mozilla/5.0 (compatible; Hort/0.1; +https://github.com/bsc9865/hort) bookmark preview';

export interface SafeFetchOptions {
  /** Maximum (decompressed) body size in bytes. */
  maxBytes: number;
  timeoutMs?: number;
  maxRedirects?: number;
  accept?: string;
  signal?: AbortSignal;
  /** `HEAD` asks for headers only; default `GET`. `POST`/`PUT` send `body` (webhooks, WebDAV). */
  method?: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE' | 'MKCOL' | 'PROPFIND';
  /** Request body for `POST`. */
  body?: Buffer;
  /** Extra request headers (override the defaults). */
  headers?: Record<string, string>;
  /** Stop after the status line and headers of the final response (empty body). */
  headersOnly?: boolean;
  /** Return non-2xx responses with their body instead of failing (APIs explain errors there). */
  allowErrorStatus?: boolean;
  /** Decides whether an IP may be contacted; defaults to blocking private/reserved ranges. */
  isAllowedAddress?: (address: string) => boolean;
  /**
   * Keep the first `maxBytes` of a larger body instead of failing: enough for the head of a web
   * page (title, icons, preview image), which some sites bury under megabytes of inline script.
   */
  truncate?: boolean;
}

export interface SafeResponse {
  /** URL after redirects. */
  url: string;
  status: number;
  headers: IncomingHttpHeaders;
  contentType: string | undefined;
  body: Buffer;
  /** With `truncate`: the body is only the first `maxBytes` of a larger response. */
  truncated?: boolean;
}

/** The URL or one of its redirects targets a forbidden scheme or address. */
export class UrlNotAllowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UrlNotAllowedError';
  }
}

export type FetchFailureKind =
  'network' | 'timeout' | 'too_large' | 'too_many_redirects' | 'http_status';

export class FetchFailedError extends Error {
  constructor(
    readonly kind: FetchFailureKind,
    message: string,
    readonly status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'FetchFailedError';
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
export const defaultIsAllowedAddress = (address: string) => !isBlockedAddress(address);

/**
 * GETs a URL with SSRF protection: only http(s), every hop's resolved IP is checked right
 * before connecting (no DNS-rebinding window), limited redirects, overall timeout and a hard
 * size limit on the decompressed body.
 */
export async function safeFetch(input: string, options: SafeFetchOptions): Promise<SafeResponse> {
  const isAllowed = options.isAllowedAddress ?? defaultIsAllowedAddress;
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRedirects = options.maxRedirects ?? 5;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  let url = parseHttpUrl(input);
  for (let redirects = 0; ; redirects++) {
    let response: IncomingMessage;
    try {
      response = await request(url, isAllowed, signal, options);
    } catch (error) {
      throw toFetchError(error, timeout, timeoutMs);
    }

    const location = response.headers.location;
    if (REDIRECT_STATUSES.has(response.statusCode ?? 0) && location) {
      response.resume();
      if (redirects >= maxRedirects) {
        throw new FetchFailedError(
          'too_many_redirects',
          `More than ${String(maxRedirects)} redirects`,
        );
      }
      url = parseHttpUrl(new URL(location, url).toString());
      continue;
    }

    const status = response.statusCode ?? 0;
    if ((status < 200 || status >= 300) && !options.allowErrorStatus) {
      response.resume();
      throw new FetchFailedError('http_status', `HTTP ${String(status)}`, status);
    }

    if (options.headersOnly || options.method === 'HEAD') {
      response.destroy();
      return {
        url: url.toString(),
        status,
        headers: response.headers,
        contentType: response.headers['content-type']?.split(';')[0]?.trim().toLowerCase(),
        body: Buffer.alloc(0),
      };
    }

    const declared = Number(response.headers['content-length']);
    if (
      Number.isFinite(declared) &&
      declared > options.maxBytes &&
      !response.headers['content-encoding'] &&
      !options.truncate
    ) {
      response.destroy();
      throw new FetchFailedError(
        'too_large',
        `Response larger than ${String(options.maxBytes)} bytes`,
      );
    }

    try {
      const { body, truncated } = await readBody(
        response,
        options.maxBytes,
        options.truncate ?? false,
      );
      return {
        url: url.toString(),
        status,
        headers: response.headers,
        contentType: response.headers['content-type']?.split(';')[0]?.trim().toLowerCase(),
        body,
        ...(truncated ? { truncated } : {}),
      };
    } catch (error) {
      throw toFetchError(error, timeout, timeoutMs);
    }
  }
}

function parseHttpUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new UrlNotAllowedError('Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlNotAllowedError(`Scheme ${url.protocol} is not allowed`);
  }
  url.hash = '';
  return url;
}

/** DNS lookup that refuses blocked addresses; used by the socket itself (no TOCTOU gap). */
function guardedLookup(isAllowed: (address: string) => boolean): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
      if (error) {
        callback(error, '', 0);
        return;
      }
      const allowed = addresses.filter((a) => isAllowed(a.address));
      if (allowed.length === 0 || allowed.length !== addresses.length) {
        callback(new UrlNotAllowedError(`${hostname} resolves to a blocked address`), '', 0);
        return;
      }
      if (options.all) {
        (callback as unknown as (err: null, addresses: LookupAddress[]) => void)(null, allowed);
      } else {
        const [first] = allowed;
        callback(null, first?.address ?? '', first?.family ?? 4);
      }
    });
  };
}

async function request(
  url: URL,
  isAllowed: (address: string) => boolean,
  signal: AbortSignal,
  options: Pick<SafeFetchOptions, 'accept' | 'method' | 'body' | 'headers'>,
): Promise<IncomingMessage> {
  const method = options.method ?? 'GET';
  const accept = options.accept ?? 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isAllowed(host)) {
    throw new UrlNotAllowedError(`${host} is a blocked address`);
  }
  const headers = {
    'user-agent': USER_AGENT,
    accept,
    'accept-encoding': 'gzip, deflate, br',
    'accept-language': 'en;q=0.9, de;q=0.8, *;q=0.5',
    ...(options.body ? { 'content-length': String(options.body.length) } : {}),
    ...options.headers,
  };
  const proxy = proxyFor(url);
  if (proxy && !(await proxiedTargetAllowed(host, isAllowed))) {
    throw new UrlNotAllowedError(`${host} resolves to a blocked address`);
  }
  return new Promise((resolve, reject) => {
    let req: http.ClientRequest;
    if (!proxy) {
      const client = url.protocol === 'https:' ? https : http;
      req = client.request(
        url,
        // agent: false – Node's own env proxy (NODE_USE_ENV_PROXY) must not take over here.
        { method, signal, agent: false, lookup: guardedLookup(isAllowed), headers },
        resolve,
      );
    } else if (url.protocol === 'https:') {
      // HTTPS through a CONNECT tunnel; TLS is end to end with the target.
      const port = url.port === '' ? 443 : Number(url.port);
      req = https.request(
        url,
        {
          method,
          signal,
          headers,
          // No agent: Node then uses createConnection (with agent: false it would not).
          createConnection: (_options, done) => {
            connectThrough(proxy, host, port, signal).then(
              (socket) => {
                done(null, tls.connect({ socket, ...(isIP(host) ? {} : { servername: host }) }));
              },
              (error: unknown) => {
                done(error instanceof Error ? error : new Error(String(error)), new Socket());
              },
            );
            return undefined;
          },
        },
        resolve,
      );
    } else {
      // Plain HTTP: the proxy gets the absolute URL.
      req = http.request(
        {
          host: proxy.hostname.replace(/^\[|\]$/g, ''),
          port: proxy.port === '' ? 80 : Number(proxy.port),
          method,
          path: url.href,
          signal,
          agent: false,
          headers: { ...headers, host: url.host, ...proxyAuthorization(proxy) },
        },
        resolve,
      );
    }
    req.on('error', reject);
    req.end(options.body);
  });
}

function readBody(
  response: IncomingMessage,
  maxBytes: number,
  truncate: boolean,
): Promise<{ body: Buffer; truncated: boolean }> {
  const encoding = response.headers['content-encoding']?.trim().toLowerCase();
  let stream: Readable = response;
  if (encoding === 'gzip' || encoding === 'x-gzip') stream = response.pipe(createGunzip());
  else if (encoding === 'deflate') stream = response.pipe(createInflate());
  else if (encoding === 'br') stream = response.pipe(createBrotliDecompress());

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        // Also stops decompression bombs: the limit applies to decompressed bytes.
        response.destroy();
        stream.destroy();
        if (truncate) {
          chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes)));
          resolve({ body: Buffer.concat(chunks), truncated: true });
          return;
        }
        reject(new FetchFailedError('too_large', `Response larger than ${String(maxBytes)} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('end', () => {
      resolve({ body: Buffer.concat(chunks), truncated: false });
    });
    stream.on('error', reject);
    response.on('error', reject);
  });
}

function toFetchError(error: unknown, timeout: AbortSignal, timeoutMs: number): Error {
  if (error instanceof UrlNotAllowedError || error instanceof FetchFailedError) return error;
  if (timeout.aborted) {
    return new FetchFailedError('timeout', `Timed out after ${String(timeoutMs)} ms`, undefined, {
      cause: error,
    });
  }
  const cause = error instanceof Error ? error : new Error(String(error));
  // The guarded lookup's error surfaces wrapped by the socket.
  if (cause.cause instanceof UrlNotAllowedError) return cause.cause;
  return new FetchFailedError('network', cause.message, undefined, { cause });
}
