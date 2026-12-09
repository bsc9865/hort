import type { Db } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { z } from 'zod';
import type { Logger } from '../logger.js';
import { checkSubscription, dueSubscriptions } from './service.js';

export const CHECK_FEED = 'check-feed';

/** One check of a subscribed feed (ADR 0094). */
export function checkFeedJob(deps: {
  db: Db;
  archiveAvailable: boolean;
  logger: Logger;
  isAllowedAddress?: ((address: string) => boolean) | undefined;
}) {
  return defineJob({
    type: CHECK_FEED,
    payload: z.object({ id: z.string() }),
    timeoutMs: 60_000,
    async handler({ id }) {
      const result = await checkSubscription(deps, id);
      if (!result.ok)
        deps.logger.error('Feed check failed', { subscription: id, error: result.error });
    },
  });
}

export function enqueueFeedCheck(db: Db, id: string): boolean {
  return (
    enqueueJob(
      db,
      CHECK_FEED,
      { id },
      { dedupeKey: `${CHECK_FEED}:${id}`, maxAttempts: 1, priority: -1 },
    ) !== null
  );
}

/** Called every few minutes: queues the subscriptions due for their hourly check. */
export function enqueueDueFeedChecks(db: Db, now = new Date()): boolean {
  let queued = false;
  for (const id of dueSubscriptions(db, now)) queued = enqueueFeedCheck(db, id) || queued;
  return queued;
}
