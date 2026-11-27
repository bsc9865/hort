import { createHmac, randomBytes } from 'node:crypto';
import {
  and,
  bookmarks,
  desc,
  eq,
  inArray,
  notInArray,
  sql,
  webhookDeliveries,
  webhooks,
  type Db,
  type DbExecutor,
  type WebhookDeliveryRow,
  type WebhookRow,
} from '@hort/db';
import { enqueueJobs } from '@hort/jobs';
import {
  WEBHOOK_FAILURE_LIMIT,
  WEBHOOKS_PER_USER_MAX,
  webhookEventSchema,
  type Webhook,
  type WebhookDelivery,
  type WebhookEvent,
} from '@hort/shared';
import { z } from 'zod';
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';
import { AppError } from '../errors.js';
import {
  FetchFailedError,
  safeFetch,
  UrlNotAllowedError,
  USER_AGENT,
} from '../fetch/safe-fetch.js';

export const WEBHOOK_DELIVERY = 'webhook-delivery';
/** Deliveries kept per webhook for the log. */
export const DELIVERIES_KEPT = 50;
const DELIVERY_TIMEOUT_MS = 10_000;
const CHUNK = 400;

const newSecret = () => `whsec_${randomBytes(24).toString('base64url')}`;

const eventsOf = (row: WebhookRow): WebhookEvent[] =>
  z.array(webhookEventSchema).catch([]).parse(row.events);

export function toApiWebhook(row: WebhookRow): Webhook {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    events: eventsOf(row),
    enabled: row.enabled,
    consecutiveFailures: row.consecutiveFailures,
    disabledReason: row.disabledReason,
    lastDeliveryAt: row.lastDeliveryAt?.toISOString() ?? null,
    lastStatus: row.lastStatus,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toApiDelivery(row: WebhookDeliveryRow): WebhookDelivery {
  return {
    id: row.id,
    event:
      row.event === 'ping' ? 'ping' : webhookEventSchema.catch('bookmark.updated').parse(row.event),
    status: row.status,
    httpStatus: row.httpStatus,
    error: row.error,
    attempts: row.attempts,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
  };
}

export function listWebhooks(db: DbExecutor, userId: string): Webhook[] {
  return db
    .select()
    .from(webhooks)
    .where(eq(webhooks.userId, userId))
    .orderBy(webhooks.createdAt)
    .all()
    .map(toApiWebhook);
}

export function findOwnWebhook(db: DbExecutor, userId: string, id: string): WebhookRow {
  const row = db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.id, id), eq(webhooks.userId, userId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Webhook not found');
  return row;
}

export function createWebhook(
  db: Db,
  userId: string,
  input: { name: string; url: string; events: WebhookEvent[] },
) {
  const count =
    db
      .select({ n: sql<number>`count(*)` })
      .from(webhooks)
      .where(eq(webhooks.userId, userId))
      .get()?.n ?? 0;
  if (count >= WEBHOOKS_PER_USER_MAX) {
    throw new AppError('CONFLICT', `At most ${String(WEBHOOKS_PER_USER_MAX)} webhooks`);
  }
  const row = db
    .insert(webhooks)
    .values({ userId, name: input.name, url: input.url, events: input.events, secret: newSecret() })
    .returning()
    .get();
  return { ...toApiWebhook(row), secret: row.secret };
}

export function updateWebhook(
  db: Db,
  userId: string,
  id: string,
  changes: {
    name?: string | undefined;
    url?: string | undefined;
    events?: WebhookEvent[] | undefined;
    enabled?: boolean | undefined;
  },
): Webhook {
  findOwnWebhook(db, userId, id);
  const row = db
    .update(webhooks)
    .set({
      ...(changes.name !== undefined ? { name: changes.name } : {}),
      ...(changes.url !== undefined ? { url: changes.url } : {}),
      ...(changes.events !== undefined ? { events: changes.events } : {}),
      ...(changes.enabled !== undefined
        ? { enabled: changes.enabled, disabledReason: null, consecutiveFailures: 0 }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(webhooks.id, id))
    .returning()
    .get();
  return toApiWebhook(row);
}

export function rotateWebhookSecret(db: Db, userId: string, id: string) {
  findOwnWebhook(db, userId, id);
  const row = db
    .update(webhooks)
    .set({ secret: newSecret(), updatedAt: new Date() })
    .where(eq(webhooks.id, id))
    .returning()
    .get();
  return { ...toApiWebhook(row), secret: row.secret };
}

export function deleteWebhook(db: Db, userId: string, id: string) {
  findOwnWebhook(db, userId, id);
  db.delete(webhooks).where(eq(webhooks.id, id)).run();
}

export function listDeliveries(db: Db, userId: string, id: string): WebhookDelivery[] {
  findOwnWebhook(db, userId, id);
  return db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookId, id))
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
    .limit(DELIVERIES_KEPT)
    .all()
    .map(toApiDelivery);
}

/** What a receiver gets: `{id, event, createdAt, data}`. */
function payload(deliveryId: string, event: string, data: unknown, now: Date): string {
  return JSON.stringify({ id: deliveryId, event, createdAt: now.toISOString(), data });
}

/** Keeps the newest deliveries of a webhook (older ones only clutter the log). */
function prune(db: DbExecutor, webhookId: string) {
  const keep = db
    .select({ id: webhookDeliveries.id })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookId, webhookId))
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
    .limit(DELIVERIES_KEPT)
    .all()
    .map((row) => row.id);
  if (keep.length < DELIVERIES_KEPT) return;
  db.delete(webhookDeliveries)
    .where(and(eq(webhookDeliveries.webhookId, webhookId), notInArray(webhookDeliveries.id, keep)))
    .run();
}

function queue(db: DbExecutor, rows: { webhookId: string; event: string; data: unknown }[]) {
  if (rows.length === 0) return 0;
  const now = new Date();
  const ids: string[] = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK);
    const inserted = db
      .insert(webhookDeliveries)
      .values(
        part.map((row) => ({
          webhookId: row.webhookId,
          event: row.event,
          payload: '',
          createdAt: now,
        })),
      )
      .returning({ id: webhookDeliveries.id })
      .all();
    inserted.forEach((delivery, index) => {
      const row = part[index];
      if (!row) return;
      db.update(webhookDeliveries)
        .set({ payload: payload(delivery.id, row.event, row.data, now) })
        .where(eq(webhookDeliveries.id, delivery.id))
        .run();
      ids.push(delivery.id);
    });
  }
  enqueueJobs(
    db,
    WEBHOOK_DELIVERY,
    ids.map((deliveryId) => ({ payload: { deliveryId } })),
    { maxAttempts: 6 },
  );
  for (const webhookId of new Set(rows.map((row) => row.webhookId))) prune(db, webhookId);
  return ids.length;
}

function subscribed(db: DbExecutor, userId: string, event: WebhookEvent): WebhookRow[] {
  return db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.userId, userId), eq(webhooks.enabled, true)))
    .all()
    .filter((row) => eventsOf(row).includes(event));
}

/** A deleted bookmark as receivers see it (the rest is gone). */
export interface DeletedBookmark {
  id: string;
  url: string;
  title: string;
}

/**
 * Queues `bookmark.created`/`bookmark.updated` deliveries with the bookmarks' current state, or
 * `bookmark.deleted` with what is left of them. Cheap when the user has no webhooks.
 * Returns the number of queued deliveries.
 */
export function emitBookmarkEvent(
  db: Db,
  userId: string,
  event: WebhookEvent,
  target: string[] | DeletedBookmark[],
): number {
  if (target.length === 0) return 0;
  const hooks = subscribed(db, userId, event);
  if (hooks.length === 0) return 0;
  let items: unknown[];
  if (event === 'bookmark.deleted') {
    items = (target as DeletedBookmark[]).map((b) => ({ id: b.id, url: b.url, title: b.title }));
  } else {
    const ids = target as string[];
    items = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      const rows = db
        .select()
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.id, part)))
        .all();
      const relations = loadRelations(
        db,
        userId,
        rows.map((row) => row.id),
      );
      items.push(...rows.map((row) => toApiBookmark(row, relations.get(row.id))));
    }
  }
  return db.transaction((tx) =>
    queue(
      tx,
      hooks.flatMap((hook) =>
        items.map((bookmark) => ({ webhookId: hook.id, event, data: { bookmark } })),
      ),
    ),
  );
}

/** Captures bookmarks before they are deleted for good (for `bookmark.deleted`). */
export function snapshotForDelete(
  db: DbExecutor,
  userId: string,
  ids: string[],
): DeletedBookmark[] {
  const out: DeletedBookmark[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    out.push(
      ...db
        .select({ id: bookmarks.id, url: bookmarks.url, title: bookmarks.title })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.id, ids.slice(i, i + CHUNK))))
        .all(),
    );
  }
  return out;
}

/** The user's trashed bookmarks, before the trash is emptied. */
export function snapshotTrash(db: DbExecutor, userId: string): DeletedBookmark[] {
  return db
    .select({ id: bookmarks.id, url: bookmarks.url, title: bookmarks.title })
    .from(bookmarks)
    .where(and(eq(bookmarks.userId, userId), eq(bookmarks.status, 'trashed')))
    .all();
}

/** "Send test event": a `ping` delivery, also to a turned-off webhook. */
export function sendPing(db: Db, userId: string, id: string): WebhookDelivery {
  const hook = findOwnWebhook(db, userId, id);
  queue(db, [
    { webhookId: hook.id, event: 'ping', data: { webhook: { id: hook.id, name: hook.name } } },
  ]);
  const row = db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookId, hook.id))
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
    .get();
  if (!row) throw new AppError('INTERNAL', 'Delivery not stored');
  return toApiDelivery(row);
}

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` – verifiable and replay-resistant. */
export function signatureHeader(secret: string, body: string, now: Date): string {
  const timestamp = Math.floor(now.getTime() / 1000);
  const signature = createHmac('sha256', secret)
    .update(`${String(timestamp)}.${body}`)
    .digest('hex');
  return `t=${String(timestamp)},v1=${signature}`;
}

export class DeliveryFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeliveryFailedError';
  }
}

/** One attempt of a delivery; throws on failure so the job queue retries with backoff. */
export async function deliver(
  db: Db,
  deliveryId: string,
  options: { isLastAttempt: boolean; isAllowedAddress?: (address: string) => boolean },
): Promise<void> {
  const delivery = db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.id, deliveryId))
    .get();
  if (delivery?.status !== 'pending') return;
  const hook = db.select().from(webhooks).where(eq(webhooks.id, delivery.webhookId)).get();
  if (!hook) return;
  if (!hook.enabled && delivery.event !== 'ping') {
    db.update(webhookDeliveries)
      .set({ status: 'failed', error: 'Webhook is turned off', updatedAt: new Date() })
      .where(eq(webhookDeliveries.id, deliveryId))
      .run();
    return;
  }
  const started = Date.now();
  let httpStatus: number | null = null;
  let error: string | null = null;
  try {
    const response = await safeFetch(hook.url, {
      method: 'POST',
      body: Buffer.from(delivery.payload),
      headers: {
        'content-type': 'application/json',
        'user-agent': USER_AGENT.replace('bookmark preview', 'webhook'),
        'hort-event': delivery.event,
        'hort-delivery': delivery.id,
        'hort-signature': signatureHeader(hook.secret, delivery.payload, new Date()),
      },
      accept: '*/*',
      maxBytes: 64 * 1024,
      maxRedirects: 0,
      timeoutMs: DELIVERY_TIMEOUT_MS,
      ...(options.isAllowedAddress ? { isAllowedAddress: options.isAllowedAddress } : {}),
    });
    httpStatus = response.status;
  } catch (caught) {
    if (caught instanceof FetchFailedError) {
      httpStatus = caught.status ?? null;
      error =
        caught.kind === 'too_many_redirects'
          ? 'Redirects are not followed'
          : caught.kind === 'http_status'
            ? `HTTP ${String(caught.status ?? 0)}`
            : caught.message;
    } else if (caught instanceof UrlNotAllowedError) {
      error = caught.message;
    } else {
      error = caught instanceof Error ? caught.message : String(caught);
    }
  }
  const now = new Date();
  const ok = error === null;
  const final = ok || options.isLastAttempt;
  db.transaction((tx) => {
    tx.update(webhookDeliveries)
      .set({
        status: ok ? 'ok' : final ? 'failed' : 'pending',
        httpStatus,
        error,
        attempts: sql`${webhookDeliveries.attempts} + 1`,
        durationMs: Date.now() - started,
        updatedAt: now,
      })
      .where(eq(webhookDeliveries.id, deliveryId))
      .run();
    if (!final) return;
    const failures = ok ? 0 : hook.consecutiveFailures + 1;
    const turnOff = !ok && failures >= WEBHOOK_FAILURE_LIMIT;
    tx.update(webhooks)
      .set({
        lastDeliveryAt: now,
        lastStatus: ok ? 'ok' : 'failed',
        consecutiveFailures: failures,
        ...(turnOff ? { enabled: false, disabledReason: 'failures' as const } : {}),
      })
      .where(eq(webhooks.id, hook.id))
      .run();
  });
  if (!ok && !final) throw new DeliveryFailedError(error ?? 'Delivery failed');
}
