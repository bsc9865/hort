import { and, eq, inArray, jobs, type Db } from '@hort/db';
import { defineJob, enqueueJob } from '@hort/jobs';
import { z } from 'zod';
import type { Logger } from '../logger.js';
import { isBackupDue, lastBackupRun, loadBackupSettings, runBackup } from './service.js';

export const BACKUP = 'backup';

/** One backup run (ADR 0039): scheduled by `enqueueDueBackup`, or "Back up now". */
export function backupJob(deps: { db: Db; dataDir: string; version: string; logger: Logger }) {
  return defineJob({
    type: BACKUP,
    payload: z.object({}),
    timeoutMs: 3 * 60 * 60 * 1000,
    async handler() {
      const run = await runBackup(deps);
      if (run.ok) deps.logger.info('Backup written', { file: run.file, size: run.size });
      else deps.logger.error('Backup failed', { error: run.error });
    },
  });
}

/** Queues a backup (at most one queued or running); returns false if one is already waiting. */
export function enqueueBackup(db: Db): boolean {
  return enqueueJob(db, BACKUP, {}, { dedupeKey: BACKUP, maxAttempts: 1 }) !== null;
}

/** Called every few minutes: queues the scheduled backup when its time has come. */
export function enqueueDueBackup(db: Db, now = new Date()): boolean {
  if (!isBackupDue(loadBackupSettings(db), lastBackupRun(db), now)) return false;
  return enqueueBackup(db);
}

export function isBackupRunning(db: Db): boolean {
  return (
    db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.type, BACKUP), inArray(jobs.status, ['queued', 'running'])))
      .get() !== undefined
  );
}
