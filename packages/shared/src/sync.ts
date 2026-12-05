import { z } from 'zod';
import { bookmarkSchema } from './bookmark.js';
import { collectionSummarySchema } from './collection.js';
import { dashboardColorSchema, groupSortModeSchema } from './dashboard.js';
import { tagSchema } from './tag.js';

/**
 * Change feed for clients that keep their own copy (ADR 0086): the server numbers every change
 * to a person's bookmarks, tags, collections and cockpit; `GET /api/sync/changes?since=` lists
 * what changed after a number, deletions included.
 */
export const SYNC_ENTITIES = [
  'bookmark',
  'tag',
  'collection',
  'dashboardTab',
  'dashboardGroup',
  'dashboardItem',
] as const;
export const syncEntitySchema = z.enum(SYNC_ENTITIES);
export type SyncEntity = z.infer<typeof syncEntitySchema>;

/** Changes older than this are forgotten; a client further behind loads everything again. */
export const SYNC_RETENTION_DAYS = 90;
export const SYNC_PAGE_MAX = 1000;

export const syncChangesQuerySchema = z.object({
  /** The `cursor` of the previous answer; 0 (or left out) for everything. */
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(SYNC_PAGE_MAX).default(500),
});

/** Cockpit parts in the feed: flat, linked by ids (the cockpit API nests them). */
export const syncDashboardTabSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    color: dashboardColorSchema.nullable(),
    columns: z.number().int(),
    sortOrder: z.number().int(),
  })
  .meta({ id: 'SyncDashboardTab' });
export const syncDashboardGroupSchema = z
  .object({
    id: z.string(),
    tabId: z.string(),
    name: z.string(),
    color: dashboardColorSchema.nullable(),
    column: z.number().int(),
    sortOrder: z.number().int(),
    sortMode: groupSortModeSchema,
  })
  .meta({ id: 'SyncDashboardGroup' });
export const syncDashboardItemSchema = z
  .object({
    id: z.string(),
    groupId: z.string(),
    bookmarkId: z.string(),
    color: dashboardColorSchema.nullable(),
    sortOrder: z.number().int(),
  })
  .meta({ id: 'SyncDashboardItem' });

const change = <E extends SyncEntity, T extends z.ZodType>(entity: E, data: T) =>
  z.object({
    /** Position in the feed; the answer's `cursor` is the last one. */
    seq: z.number().int(),
    entity: z.literal(entity),
    id: z.string(),
    changedAt: z.iso.datetime(),
    /** The current state; null when it was deleted. */
    data: data.nullable(),
  });

export const syncChangeSchema = z
  .discriminatedUnion('entity', [
    change('bookmark', bookmarkSchema),
    change('tag', tagSchema),
    change('collection', collectionSummarySchema),
    change('dashboardTab', syncDashboardTabSchema),
    change('dashboardGroup', syncDashboardGroupSchema),
    change('dashboardItem', syncDashboardItemSchema),
  ])
  .meta({ id: 'SyncChange' });
export type SyncChange = z.infer<typeof syncChangeSchema>;

export const syncCursorResponseSchema = z
  .object({
    /** The newest position in the feed: pass as `since` to get only later changes. */
    cursor: z.number().int(),
  })
  .meta({ id: 'SyncCursorResponse' });

export const syncChangesResponseSchema = z
  .object({
    /**
     * In feed order. Each entity appears once, with its latest state. A change to a tag,
     * collection, cockpit tab or group also lists the bookmarks that show its name.
     */
    changes: z.array(syncChangeSchema),
    /** Pass as `since` next time. */
    cursor: z.number().int(),
    /** More changes after `cursor`: ask again right away. */
    hasMore: z.boolean(),
  })
  .meta({ id: 'SyncChangesResponse' });
export type SyncChangesResponse = z.infer<typeof syncChangesResponseSchema>;
