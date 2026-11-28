import { users, type Db } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';
import { activeProvider, offeredFeatures, providerPost, userFeatures } from './settings.js';
import { indexBatch, type VectorCache } from './semantic.js';

export const AI_INDEX = 'ai-index';
/** One run indexes at most this long; the timer starts the next run. */
const RUN_BUDGET_MS = 20 * 60 * 1000;

/** Queues an index run when semantic search is offered (at most one waiting or running). */
export function enqueueAiIndex(db: Db, config: Config): boolean {
  if (!offeredFeatures(db, config).semanticSearch) return false;
  return enqueueJob(db, AI_INDEX, {}, { dedupeKey: AI_INDEX, maxAttempts: 3 }) !== null;
}

/**
 * Brings the semantic index up to date for everyone who uses semantic search (ADR 0047). A
 * provider error fails the run; it is retried with growing pauses.
 */
export function aiIndexJob(deps: { db: Db; config: Config; cache: VectorCache; logger: Logger }) {
  return defineJob({
    type: AI_INDEX,
    payload: z.object({}),
    timeoutMs: RUN_BUDGET_MS + 5 * 60 * 1000,
    async handler(_payload, { signal }) {
      const { db, config, cache } = deps;
      const provider = activeProvider(db, config);
      if (!provider || !offeredFeatures(db, config).semanticSearch) return;
      const post = providerPost();
      const started = Date.now();
      let indexed = 0;
      for (const user of db.select().from(users).all()) {
        if (!userFeatures(db, config, user).semanticSearch) continue;
        for (;;) {
          if (signal.aborted || Date.now() - started > RUN_BUDGET_MS) return;
          const handled = await indexBatch(db, user.id, provider, post, cache);
          if (handled === 0) break;
          indexed += handled;
        }
      }
      if (indexed > 0) deps.logger.info('Semantic index updated', { bookmarks: indexed });
    },
  });
}
