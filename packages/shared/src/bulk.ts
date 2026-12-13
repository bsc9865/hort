import { z } from 'zod';
import { tagListSchema } from './tag.js';

/** Most bookmarks one bulk request may change (the web app sends the selected ones). */
export const BULK_IDS_MAX = 1000;

/** How long a bulk operation can be undone (also how long its audit entry is kept). */
export const UNDO_RETENTION_DAYS = 30;

export const BULK_ACTION_TYPES = [
  'addTags',
  'removeTags',
  'setTags',
  'move',
  'addToCollection',
  'setStatus',
  'setReadState',
  'addToGroup',
  'trash',
  'deleteForever',
] as const;
export type BulkActionType = (typeof BULK_ACTION_TYPES)[number];

/** Tag manager operations that can be undone (ADR 0036). */
export const TAG_AUDIT_ACTIONS = ['mergeTags', 'deleteTag'] as const;
export type TagAuditAction = (typeof TAG_AUDIT_ACTIONS)[number];

/** A rule run (ADR 0045); undone like a bulk operation. */
export const RULE_AUDIT_ACTION = 'runRule';

/** Everything the audit log records. */
export const AUDIT_ACTIONS = [
  ...BULK_ACTION_TYPES,
  ...TAG_AUDIT_ACTIONS,
  RULE_AUDIT_ACTION,
] as const;

const nonEmptyTags = tagListSchema.refine((names) => names.length > 0, {
  error: 'At least one tag is required',
});

export const bulkActionSchema = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('addTags'),
      /** Added to every bookmark; existing tags are reused case-insensitively. */
      tags: nonEmptyTags,
    }),
    z.object({ type: z.literal('removeTags'), tags: nonEmptyTags }),
    z.object({
      type: z.literal('setTags'),
      /** Replaces all tags of every bookmark (empty removes all tags). */
      tags: tagListSchema,
    }),
    z.object({
      type: z.literal('move'),
      /** The only collection of every bookmark afterwards; null takes them out of all collections. */
      collectionId: z.string().min(1).max(64).nullable(),
    }),
    z.object({ type: z.literal('addToCollection'), collectionId: z.string().min(1).max(64) }),
    z.object({
      type: z.literal('setStatus'),
      /** `active` = library, `catalog` = catalog; trashed bookmarks are restored. */
      status: z.enum(['active', 'catalog']),
    }),
    z.object({ type: z.literal('setReadState'), readState: z.enum(['unread', 'reading', 'read']) }),
    z.object({
      type: z.literal('addToGroup'),
      /** Cockpit group the bookmarks are appended to; ones already in it are skipped. */
      groupId: z.string().min(1).max(64),
    }),
    z.object({ type: z.literal('trash') }),
    z.object({
      type: z.literal('deleteForever'),
      /** Only bookmarks in the trash are deleted; this cannot be undone. */
    }),
  ])
  .meta({ id: 'BulkAction' });
export type BulkAction = z.infer<typeof bulkActionSchema>;

export const bulkRequestSchema = z
  .object({
    ids: z
      .array(z.string().min(1).max(64))
      .min(1)
      .max(BULK_IDS_MAX)
      .transform((ids) => [...new Set(ids)]),
    action: bulkActionSchema,
  })
  .meta({ id: 'BulkRequest' });
export type BulkRequest = z.infer<typeof bulkRequestSchema>;

export const bulkResponseSchema = z
  .object({
    /** Bookmarks the action applied to (ids of other users or unknown ids are skipped). */
    affected: z.number().int().min(0),
    /** Pass to `POST /bookmarks/bulk/{operationId}/undo`; null when nothing can be undone. */
    operationId: z.string().nullable(),
  })
  .meta({ id: 'BulkResponse' });
export type BulkResponse = z.infer<typeof bulkResponseSchema>;

export const undoResponseSchema = z
  .object({
    /** Bookmarks restored to their state before the operation (deleted ones are skipped). */
    restored: z.number().int().min(0),
  })
  .meta({ id: 'UndoResponse' });
export type UndoResponse = z.infer<typeof undoResponseSchema>;

/** State of one bookmark before a bulk operation (stored in the audit log, server internal). */
export const auditSnapshotSchema = z.array(
  z.object({
    id: z.string(),
    status: z.enum(['active', 'catalog', 'trashed']).optional(),
    trashedAt: z.number().nullable().optional(),
    tags: z
      .array(
        z.object({
          tagId: z.string(),
          origin: z.enum(['user', 'ai', 'rule']),
          confirmed: z.boolean(),
          createdAt: z.number(),
        }),
      )
      .optional(),
    collections: z
      .array(z.object({ collectionId: z.string(), sortOrder: z.number(), createdAt: z.number() }))
      .optional(),
    /** Read state and pin before the operation, and the cockpit links it added (ADR 0045, 0101). */
    readState: z.enum(['unread', 'reading', 'read']).optional(),
    pinned: z.boolean().optional(),
    addedDashboardItems: z.array(z.string()).optional(),
  }),
);
export type AuditSnapshot = z.infer<typeof auditSnapshotSchema>;
