import type { Db } from '@hort/db';
import { defineJob } from '@hort/jobs';
import { z } from 'zod';
import type { LinkChecker } from './checker.js';
import { runDueChecks } from './service.js';

export const LINK_CHECK_BATCH = 'link-check-batch';
/** A batch stops starting new checks after this long; the next hourly run continues. */
export const BATCH_BUDGET_MS = 15 * 60 * 1000;

/** Checks due links (ADR 0029); enqueued hourly and by "check all now". */
export function linkCheckJob(deps: {
  db: Db;
  checker: LinkChecker;
  spacingMs?: number;
  budgetMs?: number;
}) {
  return defineJob({
    type: LINK_CHECK_BATCH,
    payload: z.object({}),
    // Budget plus the longest running checks of the last batch.
    timeoutMs: (deps.budgetMs ?? BATCH_BUDGET_MS) + 5 * 60 * 1000,
    async handler(_payload, { signal }) {
      await runDueChecks({
        db: deps.db,
        checker: deps.checker,
        budgetMs: deps.budgetMs ?? BATCH_BUDGET_MS,
        signal,
        ...(deps.spacingMs === undefined ? {} : { spacingMs: deps.spacingMs }),
      });
    },
  });
}
