import { z } from 'zod';
import { httpUrlSchema } from './url.js';

/** Events a webhook can subscribe to (ADR 0041). */
export const WEBHOOK_EVENTS = [
  'bookmark.created',
  'bookmark.updated',
  'bookmark.deleted',
  /** A watched page changed (ADR 0055). */
  'bookmark.changed',
] as const;
export const webhookEventSchema = z.enum(WEBHOOK_EVENTS);
export type WebhookEvent = z.infer<typeof webhookEventSchema>;

/** After this many failed deliveries in a row a webhook turns itself off. */
export const WEBHOOK_FAILURE_LIMIT = 15;
export const WEBHOOKS_PER_USER_MAX = 20;

const nameSchema = z.string().trim().min(1).max(100);
const eventsSchema = z
  .array(webhookEventSchema)
  .min(1)
  .transform((events) => [...new Set(events)]);

export const webhookSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    url: z.string(),
    events: z.array(webhookEventSchema),
    enabled: z.boolean(),
    /** Failed deliveries in a row (reset by a successful one). */
    consecutiveFailures: z.number().int().min(0),
    /** Why it was turned off automatically; null when on or turned off by hand. */
    disabledReason: z.enum(['failures']).nullable(),
    lastDeliveryAt: z.iso.datetime().nullable(),
    lastStatus: z.enum(['ok', 'failed']).nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Webhook' });
export type Webhook = z.infer<typeof webhookSchema>;

export const webhookListResponseSchema = z
  .object({ items: z.array(webhookSchema) })
  .meta({ id: 'WebhookList' });

export const createWebhookRequestSchema = z
  .object({ name: nameSchema, url: httpUrlSchema, events: eventsSchema })
  .meta({ id: 'CreateWebhookRequest' });
export type CreateWebhookRequest = z.input<typeof createWebhookRequestSchema>;

/** The signing secret is shown once, when the webhook is created or the secret replaced. */
export const webhookWithSecretSchema = webhookSchema
  .extend({ secret: z.string() })
  .meta({ id: 'WebhookWithSecret' });
export type WebhookWithSecret = z.infer<typeof webhookWithSecretSchema>;

export const updateWebhookRequestSchema = z
  .object({
    name: nameSchema.optional(),
    url: httpUrlSchema.optional(),
    events: eventsSchema.optional(),
    /** Turning it on again also resets the failure counter. */
    enabled: z.boolean().optional(),
  })
  .meta({ id: 'UpdateWebhookRequest' });
export type UpdateWebhookRequest = z.input<typeof updateWebhookRequestSchema>;

export const webhookDeliverySchema = z
  .object({
    id: z.string(),
    event: z.union([webhookEventSchema, z.literal('ping')]),
    status: z.enum(['pending', 'ok', 'failed']),
    /** HTTP status of the last attempt; null before the first or after a network error. */
    httpStatus: z.number().int().nullable(),
    /** Why the last attempt failed (English). */
    error: z.string().nullable(),
    attempts: z.number().int().min(0),
    durationMs: z.number().int().min(0).nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'WebhookDelivery' });
export type WebhookDelivery = z.infer<typeof webhookDeliverySchema>;

export const webhookDeliveryListSchema = z
  .object({ items: z.array(webhookDeliverySchema) })
  .meta({ id: 'WebhookDeliveryList' });
