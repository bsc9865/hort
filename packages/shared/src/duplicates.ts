import { z } from 'zod';
import { bookmarkSchema } from './bookmark.js';

/** Most duplicate groups returned at once (the largest groups first). */
export const DUPLICATE_GROUPS_MAX = 100;
/** Most bookmarks merged into one in a single request. */
export const MERGE_IDS_MAX = 50;

export const duplicateGroupSchema = z
  .object({
    /** The canonical address the bookmarks share (see `normalizeUrl`). */
    normalizedUrl: z.string(),
    /** The bookmark worth keeping: placed in the cockpit, most tags and collections, oldest. */
    suggestedKeepId: z.string(),
    /** Oldest first. */
    items: z.array(bookmarkSchema).min(2),
  })
  .meta({ id: 'DuplicateGroup' });
export type DuplicateGroup = z.infer<typeof duplicateGroupSchema>;

export const duplicateListResponseSchema = z
  .object({
    groups: z.array(duplicateGroupSchema),
    /** All groups, also those beyond `DUPLICATE_GROUPS_MAX`. */
    totalGroups: z.number().int().min(0),
  })
  .meta({ id: 'DuplicateListResponse' });
export type DuplicateListResponse = z.infer<typeof duplicateListResponseSchema>;

export const mergeRequestSchema = z
  .object({
    /** The bookmark that stays and receives tags, collections, notes and cockpit places. */
    keepId: z.string().min(1).max(64),
    /** Bookmarks merged into it; they move to the trash. */
    mergeIds: z
      .array(z.string().min(1).max(64))
      .min(1)
      .max(MERGE_IDS_MAX)
      .transform((ids) => [...new Set(ids)]),
  })
  .refine((value) => !value.mergeIds.includes(value.keepId), {
    error: 'keepId must not be in mergeIds',
    path: ['mergeIds'],
  })
  .meta({ id: 'MergeRequest' });
export type MergeRequest = z.infer<typeof mergeRequestSchema>;

export const mergeResponseSchema = z
  .object({
    bookmark: bookmarkSchema,
    /** Bookmarks merged and moved to the trash. */
    merged: z.number().int().min(0),
  })
  .meta({ id: 'MergeResponse' });
export type MergeResponse = z.infer<typeof mergeResponseSchema>;
