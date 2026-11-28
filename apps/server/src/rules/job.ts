import { and, bookmarks, eq, isNull, lt, or, rules, type Db } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { z } from 'zod';
import type { Logger } from '../logger.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
import { listRules, runRule } from './engine.js';

export const APPLY_RULES = 'apply-rules';
export const RUN_SCHEDULED_RULES = 'run-scheduled-rules';
const DAY_MS = 24 * 60 * 60 * 1000;

interface Deps {
  db: Db;
  archiveAvailable: boolean;
  logger: Logger;
  /** Wakes the worker for archive jobs queued by a rule. */
  notify: () => void;
}

/** Queues the on-save rules for a new bookmark (after its metadata was loaded, ADR 0045). */
export function enqueueApplyRules(db: Db, bookmarkId: string): void {
  enqueueJob(
    db,
    APPLY_RULES,
    { bookmarkId },
    { dedupeKey: `${APPLY_RULES}:${bookmarkId}`, maxAttempts: 2 },
  );
}

/** Runs every enabled on-save rule of the owner on one new bookmark, in creation order. */
export function applyRulesJob(deps: Deps) {
  return defineJob({
    type: APPLY_RULES,
    payload: z.object({ bookmarkId: z.string() }),
    timeoutMs: 60_000,
    handler({ bookmarkId }) {
      const { db } = deps;
      const bookmark = db
        .select({ userId: bookmarks.userId, status: bookmarks.status, source: bookmarks.source })
        .from(bookmarks)
        .where(eq(bookmarks.id, bookmarkId))
        .get();
      // Imports never run rules by themselves ("run now" catches up on them).
      if (!bookmark || bookmark.status === 'trashed' || bookmark.source === 'import') {
        return Promise.resolve();
      }
      const changed = new Set<string>();
      let archiveQueued = false;
      for (const rule of listRules(db, bookmark.userId)) {
        if (!rule.enabled || !rule.onSave) continue;
        const result = runRule(db, bookmark.userId, rule, [bookmarkId], {
          archiveAvailable: deps.archiveAvailable,
          record: false,
        });
        for (const id of result.affectedIds) changed.add(id);
        archiveQueued ||= result.archiveQueued;
      }
      if (changed.size > 0)
        emitBookmarkEvent(db, bookmark.userId, 'bookmark.updated', [...changed]);
      if (archiveQueued) deps.notify();
      return Promise.resolve();
    },
  });
}

/** Rules due for their daily run. */
function dueRules(db: Db, now: Date) {
  return db
    .select()
    .from(rules)
    .where(
      and(
        eq(rules.enabled, true),
        eq(rules.onSchedule, true),
        or(
          isNull(rules.lastScheduledAt),
          lt(rules.lastScheduledAt, new Date(now.getTime() - DAY_MS)),
        ),
      ),
    )
    .all();
}

/** Called every few minutes: queues the daily run when a rule is due. */
export function enqueueDueRules(db: Db, now = new Date()): boolean {
  if (dueRules(db, now).length === 0) return false;
  return (
    enqueueJob(db, RUN_SCHEDULED_RULES, {}, { dedupeKey: RUN_SCHEDULED_RULES, maxAttempts: 1 }) !==
    null
  );
}

/** The daily run of scheduled rules over the whole library; each run can be undone. */
export function scheduledRulesJob(deps: Deps) {
  return defineJob({
    type: RUN_SCHEDULED_RULES,
    payload: z.object({}),
    timeoutMs: 30 * 60 * 1000,
    handler() {
      const { db } = deps;
      const now = new Date();
      let archiveQueued = false;
      for (const rule of dueRules(db, now)) {
        db.update(rules).set({ lastScheduledAt: now }).where(eq(rules.id, rule.id)).run();
        try {
          const result = runRule(db, rule.userId, rule, undefined, {
            archiveAvailable: deps.archiveAvailable,
            record: true,
            now,
          });
          if (result.affected > 0) {
            emitBookmarkEvent(db, rule.userId, 'bookmark.updated', result.affectedIds);
            deps.logger.info('Rule applied', { rule: rule.id, affected: result.affected });
          }
          archiveQueued ||= result.archiveQueued;
        } catch (error) {
          // One broken rule must not stop the others.
          deps.logger.error('Rule failed', {
            rule: rule.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      if (archiveQueued) deps.notify();
      return Promise.resolve();
    },
  });
}
