import {
  FetchFailedError,
  safeFetch,
  UrlNotAllowedError,
  type SafeFetchOptions,
} from '../fetch/safe-fetch.js';
import type { CheckOutcome } from './classify.js';

export const CHECK_TIMEOUT_MS = 15_000;

export interface LinkChecker {
  check(url: string, signal?: AbortSignal): Promise<CheckOutcome>;
}

function isDnsFailure(error: FetchFailedError): boolean {
  const cause = error.cause;
  return (
    cause instanceof Error &&
    'code' in cause &&
    (cause.code === 'ENOTFOUND' || cause.code === 'ENODATA')
  );
}

/**
 * Requests a link like a browser would, but headers only: `HEAD` first, and `GET` (stopping
 * after the headers) when `HEAD` fails – many servers answer `HEAD` with 403/404/405 or reset
 * the connection. SSRF protection, redirects and timeouts come from `safeFetch`.
 */
export function createLinkChecker(
  options: Pick<SafeFetchOptions, 'isAllowedAddress'> & { timeoutMs?: number } = {},
): LinkChecker {
  const base = {
    maxBytes: 0,
    headersOnly: true,
    timeoutMs: options.timeoutMs ?? CHECK_TIMEOUT_MS,
    maxRedirects: 10,
    accept: '*/*',
    ...(options.isAllowedAddress ? { isAllowedAddress: options.isAllowedAddress } : {}),
  };

  const attempt = async (
    url: string,
    method: 'GET' | 'HEAD',
    signal?: AbortSignal,
  ): Promise<CheckOutcome> => {
    try {
      const response = await safeFetch(url, { ...base, method, ...(signal ? { signal } : {}) });
      return { kind: 'response', status: response.status, finalUrl: response.url };
    } catch (error) {
      if (error instanceof UrlNotAllowedError) return { kind: 'error', reason: 'blocked' };
      if (error instanceof FetchFailedError) {
        if (error.kind === 'http_status') {
          return { kind: 'http_error', status: error.status ?? 0 };
        }
        if (error.kind === 'timeout') return { kind: 'error', reason: 'timeout' };
        if (error.kind === 'too_many_redirects') {
          return { kind: 'error', reason: 'too_many_redirects' };
        }
        return { kind: 'error', reason: isDnsFailure(error) ? 'dns' : 'network' };
      }
      throw error;
    }
  };

  return {
    async check(url, signal) {
      const head = await attempt(url, 'HEAD', signal);
      const retry =
        head.kind === 'http_error' || (head.kind === 'error' && head.reason === 'network');
      return retry ? attempt(url, 'GET', signal) : head;
    },
  };
}
