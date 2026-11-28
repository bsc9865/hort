import { z } from 'zod';

/** Items in a feed (newest bookmarks first, ADR 0057). */
export const FEED_ITEMS_MAX = 50;

/** The private RSS feed of a collection or smart list; `url` is null while it is off. */
export const feedInfoSchema = z
  .object({
    /** Secret address for feed readers; anyone with it can read the feed. */
    url: z.string().nullable(),
    lastFetchedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'FeedInfo' });
export type FeedInfo = z.infer<typeof feedInfoSchema>;
