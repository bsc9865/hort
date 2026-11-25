import { jobs, type DbExecutor } from '@hort/db';

export interface EnqueueOptions {
  /** Earliest execution time (default: now). */
  runAt?: Date;
  /** At most one queued/running job per key; further enqueues are ignored. */
  dedupeKey?: string;
  maxAttempts?: number;
}

/**
 * Adds a job. Works inside a transaction, so a job is only enqueued if the surrounding
 * write commits. Returns the job id, or `null` when a job with the same dedupe key is
 * already queued or running.
 */
export function enqueueJob(
  db: DbExecutor,
  type: string,
  payload: unknown,
  options: EnqueueOptions = {},
): string | null {
  // `.all()`: the insert yields no row when skipped by the dedupe key.
  const [row] = db
    .insert(jobs)
    .values({
      type,
      payload,
      runAt: options.runAt ?? new Date(),
      dedupeKey: options.dedupeKey ?? null,
      ...(options.maxAttempts ? { maxAttempts: options.maxAttempts } : {}),
    })
    .onConflictDoNothing()
    .returning({ id: jobs.id })
    .all();
  return row?.id ?? null;
}
