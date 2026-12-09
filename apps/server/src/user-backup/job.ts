import { and, eq, inArray, jobs, type Db } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { z } from 'zod';
import type { Logger } from '../logger.js';
import { dueUserBackups, loadUserBackupPolicy, runUserBackup } from './service.js';

export const USER_BACKUP = 'user-backup';

/** One person's backup to their WebDAV folder (ADR 0093). */
export function userBackupJob(deps: {
  db: Db;
  version: string;
  logger: Logger;
  isAllowedAddress?: ((address: string) => boolean) | undefined;
}) {
  return defineJob({
    type: USER_BACKUP,
    payload: z.object({ userId: z.string() }),
    timeoutMs: 30 * 60 * 1000,
    async handler({ userId }) {
      if (!loadUserBackupPolicy(deps.db).allowed) return;
      const run = await runUserBackup(deps, userId);
      if (run.ok) deps.logger.info('Personal backup written', { userId, file: run.file });
      else deps.logger.error('Personal backup failed', { userId, error: run.error });
    },
  });
}

export function enqueueUserBackup(db: Db, userId: string): boolean {
  return (
    enqueueJob(
      db,
      USER_BACKUP,
      { userId },
      { dedupeKey: `${USER_BACKUP}:${userId}`, maxAttempts: 1, priority: -1 },
    ) !== null
  );
}

/** Called every few minutes: queues the personal backups whose time has come. */
export function enqueueDueUserBackups(db: Db, now = new Date()): boolean {
  let queued = false;
  for (const userId of dueUserBackups(db, now)) queued = enqueueUserBackup(db, userId) || queued;
  return queued;
}

export function isUserBackupRunning(db: Db, userId: string): boolean {
  return (
    db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(
          eq(jobs.type, USER_BACKUP),
          eq(jobs.dedupeKey, `${USER_BACKUP}:${userId}`),
          inArray(jobs.status, ['queued', 'running']),
        ),
      )
      .get() !== undefined
  );
}
