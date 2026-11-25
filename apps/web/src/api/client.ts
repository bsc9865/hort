import { apiErrorSchema, type ErrorCode, type FieldIssue } from '@hort/shared';
import createClient from 'openapi-fetch';
import type { paths } from './schema.gen.js';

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
  fetch: (request) => globalThis.fetch(request),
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

  const parsed = apiErrorSchema.safeParse(error);
  if (parsed.success) {
    throw new ApiRequestError(parsed.data.error.code, response.status, parsed.data.error.issues);
  }
  throw new ApiRequestError(response.status >= 500 ? 'INTERNAL' : 'NETWORK', response.status);
}
