import { z } from 'zod';
import { bookmarkSchema } from './bookmark.js';
import { dashboardColorSchema } from './dashboard.js';
import { tagListSchema } from './tag.js';
import { emailSchema } from './auth.js';
import { httpUrlSchema } from './url.js';

/**
 * Roles in a shared collection (ADR 0043): viewers read, editors also add, change and remove
 * bookmarks, admins also manage the members. The owner can do everything.
 */
export const MEMBER_ROLES = ['viewer', 'editor', 'admin'] as const;
export const memberRoleSchema = z.enum(MEMBER_ROLES);
export type MemberRole = z.infer<typeof memberRoleSchema>;
export type CollectionAccess = MemberRole | 'owner';

export const collectionMemberSchema = z
  .object({
    userId: z.string(),
    email: z.string(),
    role: memberRoleSchema,
    addedAt: z.iso.datetime(),
  })
  .meta({ id: 'CollectionMember' });
export type CollectionMember = z.infer<typeof collectionMemberSchema>;

export const collectionMemberListSchema = z
  .object({ items: z.array(collectionMemberSchema) })
  .meta({ id: 'CollectionMemberList' });

export const addMemberRequestSchema = z
  .object({
    /** An account on this instance. */
    email: emailSchema,
    role: memberRoleSchema.default('viewer'),
  })
  .meta({ id: 'AddMemberRequest' });
export type AddMemberRequest = z.input<typeof addMemberRequestSchema>;

export const updateMemberRequestSchema = z
  .object({ role: memberRoleSchema })
  .meta({ id: 'UpdateMemberRequest' });

/** A collection someone shared with you. */
export const sharedCollectionSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    color: dashboardColorSchema.nullable(),
    ownerEmail: z.string(),
    role: memberRoleSchema,
    /** Bookmarks in it and its sub-collections (trash excluded). */
    bookmarks: z.number().int().min(0),
  })
  .meta({ id: 'SharedCollection' });
export type SharedCollection = z.infer<typeof sharedCollectionSchema>;

export const sharedCollectionListSchema = z
  .object({ items: z.array(sharedCollectionSchema) })
  .meta({ id: 'SharedCollectionList' });

export const sharedBookmarksQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Words in title, address, description or note (case-insensitive). */
  q: z.string().max(200).optional(),
});

export const sharedBookmarkListSchema = z
  .object({
    collection: sharedCollectionSchema,
    items: z.array(bookmarkSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'SharedBookmarkList' });
export type SharedBookmarkList = z.infer<typeof sharedBookmarkListSchema>;

export const createSharedBookmarkRequestSchema = z
  .object({
    url: httpUrlSchema,
    title: z.string().trim().max(500).optional(),
    description: z.string().max(2000).optional(),
    note: z.string().max(100_000).optional(),
    /** Tags of the collection owner (created there if new). */
    tags: tagListSchema.optional(),
  })
  .meta({ id: 'CreateSharedBookmarkRequest' });
export type CreateSharedBookmarkRequest = z.input<typeof createSharedBookmarkRequestSchema>;

export const updateSharedBookmarkRequestSchema = createSharedBookmarkRequestSchema
  .partial()
  .meta({ id: 'UpdateSharedBookmarkRequest' });
export type UpdateSharedBookmarkRequest = z.input<typeof updateSharedBookmarkRequestSchema>;
