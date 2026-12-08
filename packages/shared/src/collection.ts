import { clientIdSchema } from './client-id.js';
import { z } from 'zod';
import { dashboardColorSchema } from './dashboard.js';

export const COLLECTION_NAME_MAX = 200;
export const COLLECTIONS_PER_BOOKMARK_MAX = 100;

const collectionNameSchema = z.string().trim().min(1).max(COLLECTION_NAME_MAX);

/** Longest saved search of a smart list (same as the library's search box). */
export const SMART_QUERY_MAX = 1000;
/** A saved search in the search language (docs/search.md); it must contain something. */
export const smartQuerySchema = z.string().trim().min(1).max(SMART_QUERY_MAX);

export const collectionSummarySchema = z
  .object({
    id: z.string(),
    parentId: z.string().nullable(),
    name: z.string(),
    /** Full path like "Work / Tools". */
    path: z.string(),
    /** People this collection is shared with (ADR 0043); 0 when not shared. */
    memberCount: z.number().int().min(0),
    color: dashboardColorSchema.nullable(),
    /** Bookmarks directly in this collection (trash excluded); for smart lists: the matches. */
    bookmarkCount: z.number().int().nonnegative(),
    /**
     * Smart lists (ADR 0044): the saved search whose results the list shows; null for normal
     * collections. Smart lists hold no bookmarks of their own and have no sub-collections.
     */
    smartQuery: z.string().nullable(),
  })
  .meta({ id: 'CollectionSummary' });
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;

export const collectionListResponseSchema = z
  .object({
    /** Depth-first order: every collection follows its parent; siblings by sort order, name. */
    items: z.array(collectionSummarySchema),
  })
  .meta({ id: 'CollectionList' });
export type CollectionListResponse = z.infer<typeof collectionListResponseSchema>;

export const createCollectionRequestSchema = z
  .object({
    id: clientIdSchema.optional(),
    name: collectionNameSchema,
    /** Omitted or null: top level. */
    parentId: z.string().nullable().optional(),
    color: dashboardColorSchema.nullable().optional(),
    /** Makes it a smart list showing the results of this search (cannot be changed later). */
    smartQuery: smartQuerySchema.optional(),
  })
  .meta({ id: 'CreateCollectionRequest' });
export type CreateCollectionRequest = z.infer<typeof createCollectionRequestSchema>;

export const updateCollectionRequestSchema = z
  .object({
    name: collectionNameSchema,
    /** Moves the collection (with its sub-collections); null = top level. */
    parentId: z.string().nullable(),
    color: dashboardColorSchema.nullable(),
    /** Changes the saved search; only for smart lists. */
    smartQuery: smartQuerySchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateCollectionRequest' });
export type UpdateCollectionRequest = z.infer<typeof updateCollectionRequestSchema>;

export const deleteCollectionResponseSchema = z
  .object({
    /** The collection and its sub-collections. */
    collectionsDeleted: z.number().int().nonnegative(),
    /** Bookmarks moved to the trash with them (only with `bookmarks=trash`). */
    bookmarksTrashed: z.number().int().nonnegative().default(0),
  })
  .meta({ id: 'DeleteCollectionResponse' });
/** What happens to the bookmarks of a deleted collection: they stay, or go to the trash. */
export const deleteCollectionQuerySchema = z.object({
  bookmarks: z.enum(['keep', 'trash']).default('keep'),
});

export type DeleteCollectionResponse = z.infer<typeof deleteCollectionResponseSchema>;

/** Collection ids for a bookmark; duplicates are dropped. */
export const collectionIdListSchema = z
  .array(z.string().min(1).max(64))
  .max(COLLECTIONS_PER_BOOKMARK_MAX)
  .transform((ids) => [...new Set(ids)]);
