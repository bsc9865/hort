import { eq, jobs, openDatabase, runMigrations, type DatabaseHandle } from '@hort/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PermanentJobError } from './errors.js';
import { enqueueJob, enqueueJobs } from './queue.js';
import { JobWorker, defaultBackoffMs, defineJob, type JobDefinition } from './worker.js';

let handle: DatabaseHandle;
let now: Date;
const logger = { info: vi.fn(), error: vi.fn() };

beforeEach(() => {
  handle = openDatabase(':memory:');
  runMigrations(handle.db);
  // Slightly in the future, so jobs enqueued with the default runAt (real now) are due.
  now = new Date(Date.now() + 60_000);
});
afterEach(() => {
  handle.close();
});

function worker(definitions: JobDefinition[], concurrency = 2) {
  return new JobWorker({
    db: handle.db,
    definitions,
    logger,
    concurrency,
    now: () => now,
    backoffMs: (attempt) => attempt * 1000,
  });
}

const job = (id: string) => handle.db.select().from(jobs).where(eq(jobs.id, id)).get();
const greet = (handler: (p: { name: string }) => Promise<void>) =>
  defineJob({ type: 'greet', payload: z.object({ name: z.string() }), handler });

describe('enqueueJob', () => {
  it('stores a queued job', () => {
    const id = enqueueJob(handle.db, 'greet', { name: 'Ada' });
    expect(id).not.toBeNull();
    expect(job(id ?? '')).toMatchObject({ type: 'greet', status: 'queued', attempts: 0 });
  });

  it('deduplicates by key while a job is queued or running', () => {
    expect(enqueueJob(handle.db, 'greet', {}, { dedupeKey: 'k' })).not.toBeNull();
    expect(enqueueJob(handle.db, 'greet', {}, { dedupeKey: 'k' })).toBeNull();
    handle.db.update(jobs).set({ status: 'done' }).run();
    expect(enqueueJob(handle.db, 'greet', {}, { dedupeKey: 'k' })).not.toBeNull();
  });

  it('is rolled back with the surrounding transaction', () => {
    expect(() =>
      handle.db.transaction((tx) => {
        enqueueJob(tx, 'greet', {});
        throw new Error('rollback');
      }),
    ).toThrow('rollback');
    expect(handle.db.select().from(jobs).all()).toHaveLength(0);
  });
});

describe('enqueueJobs', () => {
  it('adds many jobs and respects dedupe keys', () => {
    enqueueJob(handle.db, 'greet', {}, { dedupeKey: 'k1' });
    const items = Array.from({ length: 1200 }, (_, i) => ({
      payload: { i },
      dedupeKey: `k${String(i)}`,
    }));
    expect(enqueueJobs(handle.db, 'greet', items, { priority: -10 })).toBe(1199);
    expect(handle.db.select().from(jobs).where(eq(jobs.priority, -10)).all()).toHaveLength(1199);
  });
});

describe('JobWorker', () => {
  it('runs higher-priority jobs first', async () => {
    const order: string[] = [];
    const handler = (p: { name: string }) => {
      order.push(p.name);
      return Promise.resolve();
    };
    enqueueJob(handle.db, 'greet', { name: 'bulk' }, { priority: -10 });
    enqueueJob(handle.db, 'greet', { name: 'interactive' });
    const w = worker([greet(handler)], 1);
    await w.runDue();
    await w.runDue();
    expect(order).toEqual(['interactive', 'bulk']);
  });

  it('keeps a job type within its own concurrency limit', async () => {
    const started: string[] = [];
    const slow = defineJob({
      type: 'archive',
      payload: z.object({ name: z.string() }),
      concurrency: 1,
      handler: (p) => {
        started.push(p.name);
        return Promise.resolve();
      },
    });
    const quick = vi.fn(() => Promise.resolve());
    enqueueJob(handle.db, 'archive', { name: 'a1' }, { priority: 5 });
    enqueueJob(handle.db, 'archive', { name: 'a2' }, { priority: 5 });
    enqueueJob(handle.db, 'greet', { name: 'g' });
    const w = worker([slow, greet(quick)], 2);
    // Two slots, but only one archive job at a time: the second slot takes the other type.
    expect(await w.runDue()).toBe(2);
    expect(started).toEqual(['a1']);
    expect(quick).toHaveBeenCalledTimes(1);
    await w.runDue();
    expect(started).toEqual(['a1', 'a2']);
  });

  it('runs due jobs with the validated payload and marks them done', async () => {
    const handler = vi.fn(() => Promise.resolve());
    const id = enqueueJob(handle.db, 'greet', { name: 'Ada' }) ?? '';
    expect(await worker([greet(handler)]).runDue()).toBe(1);
    expect(handler).toHaveBeenCalledWith({ name: 'Ada' }, expect.objectContaining({ attempt: 1 }));
    expect(job(id)).toMatchObject({ status: 'done', attempts: 1, lockedAt: null });
  });

  it('does not run jobs before runAt', async () => {
    const handler = vi.fn(() => Promise.resolve());
    enqueueJob(handle.db, 'greet', { name: 'x' }, { runAt: new Date(now.getTime() + 5000) });
    const w = worker([greet(handler)]);
    expect(await w.runDue()).toBe(0);
    now = new Date(now.getTime() + 5000);
    expect(await w.runDue()).toBe(1);
  });

  it('retries with backoff and fails after maxAttempts', async () => {
    const handler = vi.fn(() => Promise.reject(new Error('boom')));
    const id = enqueueJob(handle.db, 'greet', { name: 'x' }, { maxAttempts: 2 }) ?? '';
    const w = worker([greet(handler)]);

    await w.runDue();
    expect(job(id)).toMatchObject({ status: 'queued', attempts: 1, lastError: 'boom' });
    expect(job(id)?.runAt.getTime()).toBe(now.getTime() + 1000);

    expect(await w.runDue()).toBe(0); // backoff not elapsed
    now = new Date(now.getTime() + 1000);
    await w.runDue();
    expect(job(id)).toMatchObject({ status: 'failed', attempts: 2 });
    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler.mock.calls.map((call) => (call as unknown[])[1])).toMatchObject([
      { attempt: 1, isLastAttempt: false },
      { attempt: 2, isLastAttempt: true },
    ]);
  });

  it('does not retry permanent errors, invalid payloads or unknown types', async () => {
    const permanent = enqueueJob(handle.db, 'greet', { name: 'x' }) ?? '';
    const invalid = enqueueJob(handle.db, 'greet', { name: 42 }) ?? '';
    const unknown = enqueueJob(handle.db, 'nope', {}) ?? '';
    const w = worker([greet(() => Promise.reject(new PermanentJobError('blocked')))], 3);
    await w.runDue();
    expect(job(permanent)).toMatchObject({ status: 'failed', lastError: 'blocked' });
    expect(job(invalid)?.status).toBe('failed');
    expect(job(unknown)).toMatchObject({ status: 'failed', lastError: 'Unknown job type "nope"' });
    expect(logger.info).toHaveBeenCalledWith(
      'Job failed permanently',
      expect.objectContaining({ error: 'blocked' }),
    );
  });

  it('respects the concurrency limit', async () => {
    let active = 0;
    let maxActive = 0;
    const handler = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
    };
    for (let i = 0; i < 5; i++) enqueueJob(handle.db, 'greet', { name: String(i) });
    const w = worker([greet(handler)], 2);
    expect(await w.runDue()).toBe(2);
    expect(maxActive).toBe(2);
  });

  it('times out hung jobs and aborts their signal', async () => {
    let aborted = false;
    const hung = defineJob({
      type: 'hang',
      payload: z.object({}),
      timeoutMs: 20,
      handler: (_p, { signal }) =>
        new Promise<void>(() => {
          signal.addEventListener('abort', () => {
            aborted = true;
          });
        }),
    });
    const id = enqueueJob(handle.db, 'hang', {}) ?? '';
    await worker([hung]).runDue();
    expect(aborted).toBe(true);
    expect(job(id)).toMatchObject({ status: 'queued', lastError: 'Job timed out after 20 ms' });
  });

  it('re-queues jobs interrupted by a crash', () => {
    const id = enqueueJob(handle.db, 'greet', { name: 'x' }) ?? '';
    handle.db.update(jobs).set({ status: 'running', lockedAt: now }).run();
    expect(worker([]).recoverInterrupted()).toBe(1);
    expect(job(id)).toMatchObject({ status: 'queued', lockedAt: null });
  });

  it('cleans up old finished jobs only', () => {
    const old = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);
    const a = enqueueJob(handle.db, 'greet', {}) ?? '';
    const b = enqueueJob(handle.db, 'greet', {}) ?? '';
    const c = enqueueJob(handle.db, 'greet', {}) ?? '';
    handle.db.update(jobs).set({ status: 'done', updatedAt: old }).where(eq(jobs.id, a)).run();
    handle.db.update(jobs).set({ status: 'failed', updatedAt: old }).where(eq(jobs.id, b)).run();
    expect(worker([]).cleanup()).toBe(1); // failed jobs are kept for 30 days
    expect(job(a)).toBeUndefined();
    expect(job(b)).toBeDefined();
    expect(job(c)).toBeDefined();
  });

  it('start() picks up queued jobs and stop() waits for running ones', async () => {
    let finished = false;
    const handler = async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      finished = true;
    };
    enqueueJob(handle.db, 'greet', { name: 'x' });
    const w = new JobWorker({ db: handle.db, definitions: [greet(handler)], logger });
    w.start();
    await vi.waitFor(() => {
      expect(handle.db.select().from(jobs).get()?.status).not.toBe('queued');
    });
    await w.stop();
    // Shutdown aborts the signal, but this handler ignores it and completes.
    expect(finished).toBe(true);
  });
});

describe('defaultBackoffMs', () => {
  it('grows exponentially up to one hour', () => {
    expect([1, 2, 3, 4].map(defaultBackoffMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
    expect(defaultBackoffMs(20)).toBe(3_600_000);
  });
});
