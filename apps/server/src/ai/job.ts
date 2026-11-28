import { AiProviderError } from '@hort/ai';
import { bookmarks, eq, users, type Db } from '@hort/db';
import { defineJob, enqueueJob, PermanentJobError } from '@hort/jobs';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';
import { activeProvider, offeredFeatures, providerPost, userFeatures } from './settings.js';
import { indexBatch, type VectorCache } from './semantic.js';
import { generateTagSuggestions } from './tags.js';

export const AI_INDEX = 'ai-index';
export const AI_SUGGEST_TAGS = 'ai-suggest-tags';
/** Local chat models on modest hardware can take a while per answer. */
export const CHAT_TIMEOUT_MS = 120_000;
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

/** Queues tag suggestions for a new bookmark when the instance offers them (ADR 0048). */
export function enqueueTagSuggestions(db: Db, config: Config, bookmarkId: string): boolean {
  if (!offeredFeatures(db, config).tagSuggestions) return false;
  return (
    enqueueJob(
      db,
      AI_SUGGEST_TAGS,
      { bookmarkId },
      { dedupeKey: `${AI_SUGGEST_TAGS}:${bookmarkId}`, maxAttempts: 3 },
    ) !== null
  );
}

/**
 * Suggests tags for one new bookmark, once its metadata is loaded. Skipped when the owner
 * turned suggestions off, for imports, and for bookmarks that went to the trash meanwhile.
 */
export function suggestTagsJob(deps: { db: Db; config: Config; logger: Logger }) {
  return defineJob({
    type: AI_SUGGEST_TAGS,
    payload: z.object({ bookmarkId: z.string() }),
    timeoutMs: CHAT_TIMEOUT_MS + 30_000,
    async handler({ bookmarkId }) {
      const { db, config } = deps;
      const provider = activeProvider(db, config);
      if (!provider) return;
      const row = db
        .select({ userId: bookmarks.userId, status: bookmarks.status, source: bookmarks.source })
        .from(bookmarks)
        .where(eq(bookmarks.id, bookmarkId))
        .get();
      if (!row || row.status === 'trashed' || row.source === 'import') return;
      const user = db.select().from(users).where(eq(users.id, row.userId)).get();
      if (!user || !userFeatures(db, config, user).tagSuggestions) return;
      try {
        await generateTagSuggestions(
          db,
          row.userId,
          bookmarkId,
          provider,
          providerPost(CHAT_TIMEOUT_MS),
        );
      } catch (error) {
        // A missing model will not appear by retrying.
        if (error instanceof AiProviderError && error.status === 404) {
          throw new PermanentJobError(error.message, { cause: error });
        }
        throw error;
      }
    },
  });
}
