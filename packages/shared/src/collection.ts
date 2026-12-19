import { clientIdSchema } from './client-id.js';
import { z } from 'zod';
import { dashboardColorSchema } from './dashboard.js';

export const COLLECTION_NAME_MAX = 200;
export const COLLECTIONS_PER_BOOKMARK_MAX = 100;

const collectionNameSchema = z.string().trim().min(1).max(COLLECTION_NAME_MAX);

/** An emoji as a collection's symbol (one grapheme, e.g. "📚" or "👩‍💻"). */
export const COLLECTION_ICON_MAX = 16;
/** Pictographs, flags (regional indicator pairs) and keycaps such as 1️⃣. */
const PICTOGRAPHIC = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
/** True for a stored icon that is an emoji (older or imported values may be words). */
const graphemes = (value: string) =>
  [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)].length;
export const isCollectionIcon = (value: string | null | undefined): value is string =>
  typeof value === 'string' &&
  value.length <= COLLECTION_ICON_MAX &&
  PICTOGRAPHIC.test(value) &&
  graphemes(value) === 1;
export const collectionIconSchema = z
  .string()
  .trim()
  .max(COLLECTION_ICON_MAX)
  .refine((value) => isCollectionIcon(value), { error: 'One emoji is expected' });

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
    /** An emoji shown before the name; null for none (older servers send nothing). */
    icon: z.string().nullable().default(null),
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
    icon: collectionIconSchema.nullable().optional(),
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
    icon: collectionIconSchema.nullable(),
    /** Changes the saved search; only for smart lists. */
    smartQuery: smartQuerySchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateCollectionRequest' });
export type UpdateCollectionRequest = z.infer<typeof updateCollectionRequestSchema>;

/** Where a collection goes: under `parentId` (null = top level), at `index` among its siblings. */
export const collectionPositionRequestSchema = z
  .object({
    parentId: z.string().nullable(),
    index: z.number().int().min(0),
  })
  .meta({ id: 'CollectionPositionRequest' });
export type CollectionPositionRequest = z.infer<typeof collectionPositionRequestSchema>;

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

/** Merging a collection into another (ADR 0091): its bookmarks and sub-collections move there. */
export const mergeCollectionRequestSchema = z
  .object({ targetId: z.string().min(1) })
  .meta({ id: 'MergeCollectionRequest' });
export type MergeCollectionRequest = z.infer<typeof mergeCollectionRequestSchema>;

export const mergeCollectionResponseSchema = z
  .object({
    /** The collection everything went to. */
    target: collectionSummarySchema,
    /** Bookmarks newly added to the target (those already in it are not counted). */
    bookmarksMoved: z.number().int().nonnegative(),
  })
  .meta({ id: 'MergeCollectionResponse' });
export type MergeCollectionResponse = z.infer<typeof mergeCollectionResponseSchema>;

export type DeleteCollectionResponse = z.infer<typeof deleteCollectionResponseSchema>;

/** Collection ids for a bookmark; duplicates are dropped. */
export const collectionIdListSchema = z
  .array(z.string().min(1).max(64))
  .max(COLLECTIONS_PER_BOOKMARK_MAX)
  .transform((ids) => [...new Set(ids)]);
