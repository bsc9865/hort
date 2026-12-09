import { z } from 'zod';
import { tagNameSchema } from './tag.js';

const feedUrl = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((value) => /^https?:\/\/[^\s]+$/i.test(value), { error: 'Must be an http(s) URL' });

/** A subscribed RSS/Atom feed (ADR 0094): new entries become bookmarks. */
export const subscriptionSchema = z
  .object({
    id: z.string(),
    url: z.string(),
    /** The feed's own title. */
    title: z.string(),
    collectionId: z.string().nullable(),
    tags: z.array(z.string()),
    enabled: z.boolean(),
    lastCheckedAt: z.iso.datetime().nullable(),
    lastOk: z.boolean().nullable(),
    /** English error message of the last check, when it failed. */
    lastError: z.string().nullable(),
    savedCount: z.number().int().min(0),
  })
  .meta({ id: 'Subscription' });
export type Subscription = z.infer<typeof subscriptionSchema>;

export const subscriptionListSchema = z
  .object({ items: z.array(subscriptionSchema) })
  .meta({ id: 'SubscriptionList' });

export const createSubscriptionSchema = z
  .object({
    url: feedUrl,
    collectionId: z.string().nullable().optional(),
    tags: z.array(tagNameSchema).max(20).optional(),
  })
  .meta({ id: 'CreateSubscription' });
export type CreateSubscription = z.infer<typeof createSubscriptionSchema>;

export const updateSubscriptionSchema = z
  .object({
    collectionId: z.string().nullable(),
    tags: z.array(tagNameSchema).max(20),
    enabled: z.boolean(),
  })
  .partial()
  .meta({ id: 'UpdateSubscription' });
export type UpdateSubscription = z.infer<typeof updateSubscriptionSchema>;
