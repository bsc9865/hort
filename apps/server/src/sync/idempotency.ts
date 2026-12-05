import { and, eq, idempotencyKeys, lt, type Db } from '@hort/db';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';

const KEEP_MS = 24 * 60 * 60 * 1000;
/** Bigger answers are not kept; repeating such a request runs it again. */
const MAX_BODY = 1024 * 1024;
const KEY_PATTERN = /^[\x21-\x7e]{8,200}$/;

/**
 * `Idempotency-Key` for changing requests (ADR 0086): a client that repeats a request after a
 * lost connection gets the first answer again instead of a second change. Keys belong to the
 * signed-in person and are kept for a day. Failed requests (5xx) are not kept, so they can be
 * repeated.
 */
export const idempotency: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = c.req.header('idempotency-key');
  const method = c.req.method;
  const user = c.var.user;
  if (!key || !user || method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    await next();
    return;
  }
  if (!KEY_PATTERN.test(key)) {
    throw new AppError('VALIDATION_FAILED', 'Idempotency-Key must be 8 to 200 visible characters');
  }
  const { db } = c.var.deps;
  const path = c.req.path;
  const where = and(eq(idempotencyKeys.userId, user.id), eq(idempotencyKeys.key, key));
  const claimed = db
    .insert(idempotencyKeys)
    .values({ userId: user.id, key, method, path })
    .onConflictDoNothing()
    .run().changes;
  if (claimed === 0) {
    const earlier = db.select().from(idempotencyKeys).where(where).get();
    if (!earlier) throw new AppError('IDEMPOTENCY_IN_PROGRESS');
    if (earlier.method !== method || earlier.path !== path) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED');
    }
    if (earlier.status === 0) throw new AppError('IDEMPOTENCY_IN_PROGRESS');
    const replay = new Response(
      earlier.body === null || earlier.status === 204 ? null : earlier.body,
      {
        status: earlier.status,
        headers: earlier.body === null ? {} : { 'content-type': 'application/json' },
      },
    );
    replay.headers.set('Idempotent-Replayed', 'true');
    return replay;
  }

  const forget = () => db.delete(idempotencyKeys).where(where).run();
  try {
    await next();
  } catch (error) {
    forget();
    throw error;
  }
  const res = c.res;
  const type = res.headers.get('content-type') ?? '';
  const empty = res.status === 204 || res.headers.get('content-length') === '0';
  if (res.status >= 500 || (!empty && !type.includes('application/json'))) {
    forget();
    return;
  }
  const body = empty ? null : await res.clone().text();
  if (body !== null && body.length > MAX_BODY) {
    forget();
    return;
  }
  db.update(idempotencyKeys).set({ status: res.status, body }).where(where).run();
};

export function purgeIdempotencyKeys(db: Db, now = new Date()): number {
  return db
    .delete(idempotencyKeys)
    .where(lt(idempotencyKeys.createdAt, new Date(now.getTime() - KEEP_MS)))
    .run().changes;
}
