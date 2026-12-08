import { isEntryPageRedirect, normalizeUrl, type LinkCheckState } from '@hort/shared';

/** What happened when the link was requested (see `checkUrl`). */
export type CheckOutcome =
  /** A 2xx answer at `finalUrl` (after redirects). */
  | { kind: 'response'; status: number; finalUrl: string }
  /** A non-2xx answer (after redirects and the GET fallback). */
  | { kind: 'http_error'; status: number }
  | { kind: 'error'; reason: 'dns' | 'timeout' | 'network' | 'too_many_redirects' | 'blocked' };

export interface Classified {
  state: LinkCheckState;
  httpStatus: number | null;
  finalUrl: string | null;
  failures: number;
}

/** Gone for good: no point in waiting for a second opinion. */
const GONE = new Set([404, 410, 451]);
/** Temporary by definition. */
const TRANSIENT_4XX = new Set([408, 425, 429]);

/**
 * Turns one check into a state (ADR 0029). Gone pages and unknown hosts are broken at once;
 * timeouts, network and server errors only after the second failure in a row, so a short
 * outage never marks a link as dead. Other 4xx answers (401, 403, …) mean the page exists.
 */
export function classify(outcome: CheckOutcome, url: string, previousFailures: number): Classified {
  const transient = (httpStatus: number | null): Classified => {
    const failures = previousFailures + 1;
    return { state: failures >= 2 ? 'broken' : 'failing', httpStatus, finalUrl: null, failures };
  };
  switch (outcome.kind) {
    case 'response': {
      // An entry page moving within its own site (deepl.com → deepl.com/en) is no news.
      const moved =
        normalizeUrl(outcome.finalUrl) !== normalizeUrl(url) &&
        !isEntryPageRedirect(url, outcome.finalUrl);
      return {
        state: moved ? 'redirect' : 'ok',
        httpStatus: outcome.status,
        finalUrl: moved ? outcome.finalUrl : null,
        failures: 0,
      };
    }
    case 'http_error':
      if (GONE.has(outcome.status)) {
        return { state: 'broken', httpStatus: outcome.status, finalUrl: null, failures: 0 };
      }
      if (outcome.status >= 500 || TRANSIENT_4XX.has(outcome.status)) {
        return transient(outcome.status);
      }
      return { state: 'ok', httpStatus: outcome.status, finalUrl: null, failures: 0 };
    case 'error':
      if (outcome.reason === 'dns') {
        return { state: 'broken', httpStatus: null, finalUrl: null, failures: 0 };
      }
      if (outcome.reason === 'blocked') {
        return { state: 'blocked', httpStatus: null, finalUrl: null, failures: 0 };
      }
      return transient(null);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const RECHECK_DAYS = { regular: 30, broken: 7, failing: 1 } as const;
const JITTER_DAYS = 3;

/**
 * When to check again: healthy links about monthly (± 3 days, so a big import does not come
 * due all at once again), broken ones weekly, a first failure the next day.
 */
export function nextCheckAt(state: LinkCheckState, now: Date, random = Math.random): Date {
  if (state === 'broken') return new Date(now.getTime() + RECHECK_DAYS.broken * DAY_MS);
  if (state === 'failing') return new Date(now.getTime() + RECHECK_DAYS.failing * DAY_MS);
  const jitter = (random() * 2 - 1) * JITTER_DAYS;
  return new Date(now.getTime() + (RECHECK_DAYS.regular + jitter) * DAY_MS);
}
