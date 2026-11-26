import { z } from 'zod';
import {
  BOOKMARK_TITLE_MAX,
  bookmarkSourceSchema,
  editableBookmarkStatusSchema,
} from './bookmark.js';
import { COLLECTION_NAME_MAX, collectionIdListSchema } from './collection.js';
import { tagListSchema } from './tag.js';
import { httpUrlSchema } from './url.js';

/** Most bookmarks saved or looked up in one request (e.g. all tabs of a browser window). */
export const BATCH_MAX = 100;

export const createBookmarksBatchRequestSchema = z
  .object({
    items: z
      .array(
        z.object({
          url: httpUrlSchema,
          title: z.string().trim().max(BOOKMARK_TITLE_MAX).optional(),
        }),
      )
      .min(1)
      .max(BATCH_MAX),
    /** Tag names for every bookmark. */
    tags: tagListSchema.optional(),
    /** Existing collections for every bookmark. */
    collectionIds: collectionIdListSchema.optional(),
    /** Creates a new top-level collection with this name and puts every bookmark in it. */
    newCollectionName: z.string().trim().min(1).max(COLLECTION_NAME_MAX).optional(),
    status: editableBookmarkStatusSchema.optional(),
    source: bookmarkSourceSchema.optional(),
    /** Skip addresses already saved (normalized comparison, trash excluded). Default: true. */
    skipDuplicates: z.boolean().default(true),
  })
  .meta({ id: 'CreateBookmarksBatchRequest' });
export type CreateBookmarksBatchRequest = z.input<typeof createBookmarksBatchRequestSchema>;

export const createBookmarksBatchResponseSchema = z
  .object({
    /** Ids of the new bookmarks, in request order. */
    createdIds: z.array(z.string()),
    /** Items skipped because the address was already saved (or repeated in the request). */
    skipped: z.number().int().min(0),
    /** The new collection, when `newCollectionName` was given. */
    collectionId: z.string().nullable(),
  })
  .meta({ id: 'CreateBookmarksBatchResponse' });
export type CreateBookmarksBatchResponse = z.infer<typeof createBookmarksBatchResponseSchema>;

export const bookmarkLookupManyRequestSchema = z
  .object({ urls: z.array(httpUrlSchema).min(1).max(BATCH_MAX) })
  .meta({ id: 'BookmarkLookupManyRequest' });

export const bookmarkLookupManyResponseSchema = z
  .object({
    /** One entry per requested URL that is already saved (trash excluded). */
    matches: z.array(z.object({ url: z.string(), bookmarkId: z.string() })),
  })
  .meta({ id: 'BookmarkLookupManyResponse' });
export type BookmarkLookupManyResponse = z.infer<typeof bookmarkLookupManyResponseSchema>;
