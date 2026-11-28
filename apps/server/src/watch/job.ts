import type { Db } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { z } from 'zod';
import type { Logger } from '../logger.js';
import { runDueWatches, type PageFetcher } from './service.js';

export const WATCH_PAGES = 'watch-pages';
const BUDGET_MS = 10 * 60 * 1000;

/** Queues a run over due watched pages (hourly, and right after watching starts). */
export function enqueueWatchPages(db: Db): boolean {
  return (
    enqueueJob(db, WATCH_PAGES, {}, { dedupeKey: WATCH_PAGES, maxAttempts: 1, priority: -1 }) !==
    null
  );
}

/** Change detection (ADR 0055): fetches due watched pages and compares their text. */
export function watchPagesJob(deps: { db: Db; fetchPage: PageFetcher; logger: Logger }) {
  return defineJob({
    type: WATCH_PAGES,
    payload: z.object({}),
    timeoutMs: BUDGET_MS + 2 * 60 * 1000,
    async handler(_payload, { signal }) {
      const checked = await runDueWatches(deps.db, deps.fetchPage, { budgetMs: BUDGET_MS, signal });
      if (checked > 0) deps.logger.info('Checked watched pages', { pages: checked });
    },
  });
}
