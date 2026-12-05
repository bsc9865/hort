import { apiErrorSchema, type ErrorCode, type FieldIssue } from '@hort/shared';
import createClient from 'openapi-fetch';
import type { paths } from './schema.gen.js';
import { isDesktop, reportUnreachable } from '../lib/desktop.js';
import { desktopFetch } from '../lib/outbox.js';

/** Error codes the UI can show: every API code plus client-side network failures. */
export type UiErrorCode = ErrorCode | 'NETWORK';

export class ApiRequestError extends Error {
  constructor(
    readonly code: UiErrorCode,
    readonly status: number,
    readonly issues: FieldIssue[] = [],
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'ApiRequestError';
  }
}

export const api = createClient<paths>({
  // Absolute base URL: `Request` cannot resolve relative URLs outside the browser (tests).
  baseUrl: `${globalThis.location.origin}/api`,
  credentials: 'same-origin',
  // Look up fetch per call instead of capturing it at module load (allows test stubs).
  // The desktop app queues changes while the server is out of reach (ADR 0086).
  fetch: (request) => (isDesktop ? desktopFetch(request) : globalThis.fetch(request)),
});

type FetchResult<T> = Promise<{ data?: T; error?: unknown; response: Response }>;

/**
 * Awaits an openapi-fetch call and returns its data, or throws an `ApiRequestError`
 * carrying the API error code (so the UI can show a translated message).
 */
export async function unwrap<T>(request: FetchResult<T>): Promise<T> {
  let result: Awaited<FetchResult<T>>;
  try {
    result = await request;
  } catch (cause) {
    throw new ApiRequestError('NETWORK', 0, [], { cause });
  }
  const { data, error, response } = result;
  if (response.ok) return data as T;
  // The desktop app answers itself when it cannot reach the server (ADR 0083).
  const desktopReason = response.headers.get('x-hort-desktop');
  if (desktopReason !== null) {
    if (desktopReason === 'offline') reportUnreachable();
    throw new ApiRequestError('NETWORK', response.status);
  }

  const parsed = apiErrorSchema.safeParse(error);
  if (parsed.success) {
    throw new ApiRequestError(parsed.data.error.code, response.status, parsed.data.error.issues);
  }
  throw new ApiRequestError(response.status >= 500 ? 'INTERNAL' : 'NETWORK', response.status);
}

type Defined<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

/**
 * Drops keys whose value is undefined. Zod infers optional fields as `?: T | undefined`,
 * while the OpenAPI-generated types (with exactOptionalPropertyTypes) want them omitted.
 */
export function omitUndefined<T extends object>(value: T): Defined<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Defined<T>;
}
