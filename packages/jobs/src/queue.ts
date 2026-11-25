import { jobs, type DbExecutor } from '@hort/db';

export interface EnqueueOptions {
  /** Earliest execution time (default: now). */
  runAt?: Date;
  /** At most one queued/running job per key; further enqueues are ignored. */
  dedupeKey?: string;
  maxAttempts?: number;
  /** Higher runs first (default 0). Use negative values for bulk work. */
  priority?: number;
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
      ...(options.priority ? { priority: options.priority } : {}),
    })
    .onConflictDoNothing()
    .returning({ id: jobs.id })
    .all();
  return row?.id ?? null;
}

export interface BulkJob {
  payload: unknown;
  dedupeKey?: string;
}

/** Enqueues many jobs of one type efficiently (chunked multi-row inserts); returns the count added. */
export function enqueueJobs(
  db: DbExecutor,
  type: string,
  items: BulkJob[],
  options: Omit<EnqueueOptions, 'dedupeKey'> = {},
): number {
  const runAt = options.runAt ?? new Date();
  let added = 0;
  for (let i = 0; i < items.length; i += 500) {
    const rows = items.slice(i, i + 500).map((item) => ({
      type,
      payload: item.payload,
      runAt,
      dedupeKey: item.dedupeKey ?? null,
      ...(options.maxAttempts ? { maxAttempts: options.maxAttempts } : {}),
      ...(options.priority ? { priority: options.priority } : {}),
    }));
    added += db.insert(jobs).values(rows).onConflictDoNothing().run().changes;
  }
  return added;
}
