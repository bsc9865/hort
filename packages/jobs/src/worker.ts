import { and, asc, desc, eq, jobs, lt, lte, notInArray, sql, type Db, type JobRow } from '@hort/db';
import type { ZodType } from 'zod';
import { JobTimeoutError, PermanentJobError } from './errors.js';

export interface JobContext {
  /** 1 for the first run. */
  attempt: number;
  /** No retry follows if this run fails (permanent errors never retry either). */
  isLastAttempt: boolean;
  /** Aborted on timeout or worker shutdown. */
  signal: AbortSignal;
}

export interface JobDefinition<P = unknown> {
  type: string;
  payload: ZodType<P>;
  // Method syntax (bivariant) so definitions with specific payloads fit JobDefinition<unknown>[].
  handler(payload: P, context: JobContext): Promise<void>;
  timeoutMs?: number;
  /**
   * At most this many jobs of this type run at the same time (e.g. 1 for jobs sharing one
   * browser), so they never take every worker slot. Default: no extra limit.
   */
  concurrency?: number;
}

export interface JobLogger {
  info(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

export interface WorkerOptions {
  db: Db;
  definitions: JobDefinition[];
  logger: JobLogger;
  concurrency?: number;
  pollIntervalMs?: number;
  now?: () => Date;
  /** Delay before retry number `attempt` (1-based). */
  backoffMs?: (attempt: number) => number;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const DAY = 24 * 60 * 60 * 1000;

/** Exponential backoff: 30 s, 1 min, 2 min, … capped at 1 h. */
export function defaultBackoffMs(attempt: number): number {
  return Math.min(30_000 * 2 ** (attempt - 1), 60 * 60 * 1000);
}

/** Defines a job type with a Zod-validated payload. */
export function defineJob<P>(definition: JobDefinition<P>): JobDefinition<P> {
  return definition;
}

/**
 * Runs queued jobs in this process. Claims happen in synchronous SQLite transactions,
 * so a job is never executed twice concurrently.
 */
export class JobWorker {
  private readonly definitions: Map<string, JobDefinition>;
  private readonly concurrency: number;
  private readonly pollIntervalMs: number;
  private readonly now: () => Date;
  private readonly backoffMs: (attempt: number) => number;
  private readonly running = new Set<Promise<void>>();
  private readonly runningByType = new Map<string, number>();
  private readonly shutdown = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private started = false;

  constructor(private readonly options: WorkerOptions) {
    this.definitions = new Map(options.definitions.map((d) => [d.type, d]));
    this.concurrency = options.concurrency ?? 2;
    this.pollIntervalMs = options.pollIntervalMs ?? 1000;
    this.now = options.now ?? (() => new Date());
    this.backoffMs = options.backoffMs ?? defaultBackoffMs;
  }

  /** Re-queues jobs interrupted by a crash or restart, then polls for due jobs. */
  start(): void {
    if (this.started) return;
    this.started = true;
    const recovered = this.recoverInterrupted();
    if (recovered > 0) this.options.logger.info('Re-queued interrupted jobs', { count: recovered });
    this.schedule(0);
  }

  /** Stops polling, aborts running jobs and waits for them to settle. */
  async stop(): Promise<void> {
    this.started = false;
    clearTimeout(this.timer);
    this.shutdown.abort();
    await Promise.allSettled([...this.running]);
  }

  /** Triggers an immediate poll (e.g. right after enqueueing). */
  notify(): void {
    if (this.started) this.schedule(0);
  }

  /** Starts as many due jobs as capacity allows; resolves when those have finished. */
  async runDue(): Promise<number> {
    const started: Promise<void>[] = [];
    while (this.running.size < this.concurrency) {
      const job = this.claim(this.saturatedTypes());
      if (!job) break;
      this.runningByType.set(job.type, (this.runningByType.get(job.type) ?? 0) + 1);
      const run = this.execute(job).finally(() => {
        this.running.delete(run);
        this.runningByType.set(job.type, (this.runningByType.get(job.type) ?? 1) - 1);
      });
      this.running.add(run);
      started.push(run);
    }
    await Promise.all(started);
    return started.length;
  }

  /** Deletes finished jobs: done after 7 days, failed after 30 days. */
  cleanup(): number {
    const now = this.now().getTime();
    const { db } = this.options;
    const done = db
      .delete(jobs)
      .where(and(eq(jobs.status, 'done'), lt(jobs.updatedAt, new Date(now - 7 * DAY))))
      .run().changes;
    const failed = db
      .delete(jobs)
      .where(and(eq(jobs.status, 'failed'), lt(jobs.updatedAt, new Date(now - 30 * DAY))))
      .run().changes;
    return done + failed;
  }

  recoverInterrupted(): number {
    return this.options.db
      .update(jobs)
      .set({ status: 'queued', lockedAt: null })
      .where(eq(jobs.status, 'running'))
      .run().changes;
  }

  private schedule(delayMs: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.tick();
    }, delayMs);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    if (!this.started) return;
    try {
      // Fire and forget: capacity is checked in runDue; finished jobs trigger the next tick.
      const runs = this.runDue();
      this.schedule(this.pollIntervalMs);
      if ((await runs) > 0) this.schedule(0);
    } catch (error) {
      this.options.logger.error('Job worker tick failed', { error: String(error) });
      this.schedule(this.pollIntervalMs);
    }
  }

  /** Job types that reached their own concurrency limit. */
  private saturatedTypes(): string[] {
    return [...this.definitions.values()]
      .filter(
        (definition) =>
          definition.concurrency !== undefined &&
          (this.runningByType.get(definition.type) ?? 0) >= definition.concurrency,
      )
      .map((definition) => definition.type);
  }

  private claim(skipTypes: string[] = []): JobRow | undefined {
    const { db } = this.options;
    const now = this.now();
    return db.transaction((tx) => {
      const next = tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(
          and(
            eq(jobs.status, 'queued'),
            lte(jobs.runAt, now),
            skipTypes.length > 0 ? notInArray(jobs.type, skipTypes) : undefined,
          ),
        )
        .orderBy(desc(jobs.priority), asc(jobs.runAt), asc(jobs.id))
        .limit(1)
        .get();
      if (!next) return undefined;
      return tx
        .update(jobs)
        .set({
          status: 'running',
          lockedAt: now,
          attempts: sql`${jobs.attempts} + 1`,
          updatedAt: now,
        })
        .where(and(eq(jobs.id, next.id), eq(jobs.status, 'queued')))
        .returning()
        .get();
    });
  }

  private async execute(job: JobRow): Promise<void> {
    const { logger } = this.options;
    const definition = this.definitions.get(job.type);
    if (!definition) {
      this.fail(job, new PermanentJobError(`Unknown job type "${job.type}"`));
      return;
    }
    const payload = definition.payload.safeParse(job.payload);
    if (!payload.success) {
      this.fail(job, new PermanentJobError(`Invalid payload: ${payload.error.message}`));
      return;
    }

    const timeoutMs = definition.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const onShutdown = () => {
      controller.abort(this.shutdown.signal.reason);
    };
    this.shutdown.signal.addEventListener('abort', onShutdown, { once: true });
    let timeout: NodeJS.Timeout | undefined;

    try {
      await Promise.race([
        definition.handler(payload.data, {
          attempt: job.attempts,
          isLastAttempt: job.attempts >= job.maxAttempts,
          signal: controller.signal,
        }),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            const error = new JobTimeoutError(timeoutMs);
            controller.abort(error);
            reject(error);
          }, timeoutMs);
        }),
      ]);
      this.options.db
        .update(jobs)
        .set({ status: 'done', lockedAt: null, lastError: null, updatedAt: this.now() })
        .where(eq(jobs.id, job.id))
        .run();
    } catch (error) {
      if (this.shutdown.signal.aborted) {
        // Interrupted by shutdown: run again after restart without counting the attempt.
        this.options.db
          .update(jobs)
          .set({ status: 'queued', lockedAt: null, attempts: job.attempts - 1 })
          .where(eq(jobs.id, job.id))
          .run();
        return;
      }
      const details = {
        jobId: job.id,
        type: job.type,
        attempt: job.attempts,
        error: error instanceof Error ? error.message : String(error),
      };
      // Permanent failures are expected outcomes (e.g. a page that is gone), not server errors.
      if (error instanceof PermanentJobError) logger.info('Job failed permanently', details);
      else logger.error('Job failed', details);
      this.fail(job, error);
    } finally {
      clearTimeout(timeout);
      this.shutdown.signal.removeEventListener('abort', onShutdown);
    }
  }

  private fail(job: JobRow, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const permanent = error instanceof PermanentJobError;
    const exhausted = job.attempts >= job.maxAttempts;
    const now = this.now();
    this.options.db
      .update(jobs)
      .set(
        permanent || exhausted
          ? { status: 'failed', lockedAt: null, lastError: message, updatedAt: now }
          : {
              status: 'queued',
              lockedAt: null,
              lastError: message,
              runAt: new Date(now.getTime() + this.backoffMs(job.attempts)),
              updatedAt: now,
            },
      )
      .where(eq(jobs.id, job.id))
      .run();
  }
}
