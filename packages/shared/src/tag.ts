import { clientIdSchema } from './client-id.js';
import { z } from 'zod';
import { dashboardColorSchema } from './dashboard.js';

export const TAG_NAME_MAX = 100;
export const TAGS_PER_BOOKMARK_MAX = 100;

/** A tag name: trimmed, inner whitespace collapsed, 1–100 characters. */
export const tagNameSchema = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(TAG_NAME_MAX));

/** Tag names for a bookmark; duplicates (case-insensitive) are dropped, first spelling wins. */
export const tagListSchema = z
  .array(tagNameSchema)
  .max(TAGS_PER_BOOKMARK_MAX)
  .transform((names) => {
    const seen = new Set<string>();
    return names.filter((name) => {
      const key = tagKey(name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

/** Case-insensitive identity of a tag name (Unicode-aware, unlike SQLite's lower()). */
export function tagKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Tag colors reuse the cockpit palette (accent dots only, so contrast stays AA). */
export const tagColorSchema = dashboardColorSchema;
export type TagColor = z.infer<typeof tagColorSchema>;

/** How deep tags may nest (a guard against runaway trees; real trees are shallow). */
export const TAG_DEPTH_MAX = 10;

export const tagSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    /** Parent tag (hierarchical tags, ADR 0036); null for a top-level tag. */
    parentId: z.string().nullable(),
    /** Decorative accent from the cockpit palette; null for none. */
    color: tagColorSchema.nullable(),
    /** Bookmarks with this tag, trash excluded. */
    count: z.number().int().nonnegative(),
  })
  .meta({ id: 'Tag' });
export type Tag = z.infer<typeof tagSchema>;

export const tagListQuerySchema = z.object({
  /** Prefix or word-start match on the name, case-insensitive; empty lists the most used tags. */
  q: z.string().max(TAG_NAME_MAX).optional(),
  limit: z.coerce.number().int().min(1).max(10_000).default(20),
});

export const tagListResponseSchema = z
  .object({ items: z.array(tagSchema) })
  .meta({ id: 'TagList' });
export type TagListResponse = z.infer<typeof tagListResponseSchema>;

export const createTagRequestSchema = z
  .object({
    id: clientIdSchema.optional(),
    name: tagNameSchema,
    parentId: z.string().nullable().default(null),
    color: tagColorSchema.nullable().default(null),
  })
  .meta({ id: 'CreateTagRequest' });
export type CreateTagRequest = z.input<typeof createTagRequestSchema>;

export const updateTagRequestSchema = z
  .object({
    /** Renaming to the name of another tag fails with CONFLICT – merge the tags instead. */
    name: tagNameSchema.optional(),
    /** Moves the tag in the tree; null makes it a top-level tag. */
    parentId: z.string().nullable().optional(),
    color: tagColorSchema.nullable().optional(),
  })
  .meta({ id: 'UpdateTagRequest' });
export type UpdateTagRequest = z.input<typeof updateTagRequestSchema>;

export const mergeTagsRequestSchema = z
  .object({
    /** Tags merged into the target and then deleted (the target itself is ignored here). */
    sourceIds: z.array(z.string()).min(1).max(1000),
    targetId: z.string(),
  })
  .meta({ id: 'MergeTagsRequest' });
export type MergeTagsRequest = z.infer<typeof mergeTagsRequestSchema>;

export const tagOperationResponseSchema = z
  .object({
    /** Tags merged or deleted. */
    tags: z.number().int().min(0),
    /** Bookmarks whose tags changed. */
    bookmarks: z.number().int().min(0),
    /** Pass to `POST /tags/operations/{operationId}/undo` within 30 days. */
    operationId: z.string(),
  })
  .meta({ id: 'TagOperationResponse' });
export type TagOperationResponse = z.infer<typeof tagOperationResponseSchema>;

export const tagUndoResponseSchema = z
  .object({ restored: z.number().int().min(0) })
  .meta({ id: 'TagUndoResponse' });
export type TagUndoResponse = z.infer<typeof tagUndoResponseSchema>;

/** State before a tag merge or delete (stored in the audit log, server internal). */
export const tagAuditSnapshotSchema = z.object({
  /** Deleted tags, parents before children. */
  tags: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      parentId: z.string().nullable(),
      color: z.string().nullable(),
      createdAt: z.number(),
      updatedAt: z.number(),
    }),
  ),
  /** Bookmark links of the deleted tags. */
  links: z.array(
    z.object({
      bookmarkId: z.string(),
      tagId: z.string(),
      origin: z.enum(['user', 'ai', 'rule']),
      confirmed: z.boolean(),
      createdAt: z.number(),
    }),
  ),
  /** Links to the merge target that the merge created. */
  added: z.array(z.object({ bookmarkId: z.string(), tagId: z.string() })),
  /** Tags whose parent changed, with the parent before. */
  moved: z.array(z.object({ id: z.string(), parentId: z.string().nullable() })),
});
export type TagAuditSnapshot = z.infer<typeof tagAuditSnapshotSchema>;
