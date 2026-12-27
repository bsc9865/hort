import { clientIdSchema } from './client-id.js';
import { z } from 'zod';
import { httpUrlSchema } from './url.js';

/**
 * Fixed palette for tabs, groups and links. Colors are decorative accents (stripes, dots);
 * text keeps the theme colors, so contrast stays WCAG AA in light and dark mode.
 */
export const DASHBOARD_COLORS = [
  'slate',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
] as const;
export const dashboardColorSchema = z.enum(DASHBOARD_COLORS);
export type DashboardColor = z.infer<typeof dashboardColorSchema>;

export const DASHBOARD_MAX_COLUMNS = 6;
/**
 * As long as a collection name: tabs and groups are made from collections ("from collections"),
 * so a shorter limit made such a cockpit uneditable and its export unrestorable.
 */
export const DASHBOARD_NAME_MAX = 200;

const nameSchema = z.string().trim().min(1).max(DASHBOARD_NAME_MAX);
const columnsSchema = z.number().int().min(1).max(DASHBOARD_MAX_COLUMNS);

export const GROUP_SORT_MODES = ['manual', 'alpha'] as const;
export const groupSortModeSchema = z.enum(GROUP_SORT_MODES);
export type GroupSortMode = z.infer<typeof groupSortModeSchema>;

export const dashboardItemSchema = z
  .object({
    id: z.string(),
    color: dashboardColorSchema.nullable(),
    bookmark: z.object({
      id: z.string(),
      url: z.string(),
      title: z.string(),
      faviconUrl: z.string().nullable(),
    }),
  })
  .meta({ id: 'DashboardItem' });
export type DashboardItem = z.infer<typeof dashboardItemSchema>;

export const dashboardGroupSchema = z
  .object({
    id: z.string(),
    tabId: z.string(),
    name: z.string(),
    color: dashboardColorSchema.nullable(),
    /** 1-based column; values above the tab's column count are shown in the last column. */
    column: columnsSchema,
    /** `alpha`: clients show the links sorted by title; the manual order is kept. */
    sortMode: groupSortModeSchema,
    items: z.array(dashboardItemSchema),
  })
  .meta({ id: 'DashboardGroup' });
export type DashboardGroup = z.infer<typeof dashboardGroupSchema>;

export const dashboardTabSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    color: dashboardColorSchema.nullable(),
    columns: columnsSchema,
    groups: z.array(dashboardGroupSchema),
  })
  .meta({ id: 'DashboardTab' });
export type DashboardTab = z.infer<typeof dashboardTabSchema>;

export const dashboardSchema = z
  .object({ tabs: z.array(dashboardTabSchema) })
  .meta({ id: 'Dashboard' });
export type Dashboard = z.infer<typeof dashboardSchema>;

export const createTabRequestSchema = z
  .object({
    id: clientIdSchema.optional(),
    name: nameSchema,
    color: dashboardColorSchema.nullable().optional(),
    columns: columnsSchema.optional(),
  })
  .meta({ id: 'CreateDashboardTabRequest' });
export type CreateTabRequest = z.infer<typeof createTabRequestSchema>;

export const updateTabRequestSchema = z
  .object({ name: nameSchema, color: dashboardColorSchema.nullable(), columns: columnsSchema })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateDashboardTabRequest' });
export type UpdateTabRequest = z.infer<typeof updateTabRequestSchema>;

export const createGroupRequestSchema = z
  .object({
    id: clientIdSchema.optional(),
    tabId: z.string().min(1),
    name: nameSchema,
    color: dashboardColorSchema.nullable().optional(),
    column: columnsSchema.optional(),
  })
  .meta({ id: 'CreateDashboardGroupRequest' });
export type CreateGroupRequest = z.infer<typeof createGroupRequestSchema>;

export const updateGroupRequestSchema = z
  .object({
    name: nameSchema,
    color: dashboardColorSchema.nullable(),
    column: columnsSchema,
    sortMode: groupSortModeSchema,
    /** Move the group to another tab (appended to the end of its column). */
    tabId: z.string().min(1),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateDashboardGroupRequest' });
export type UpdateGroupRequest = z.infer<typeof updateGroupRequestSchema>;

/** Add an existing bookmark, or a URL (an existing bookmark with that URL is reused). */
export const createItemRequestSchema = z
  .union([
    z.object({
      id: clientIdSchema.optional(),
      groupId: z.string().min(1),
      bookmarkId: z.string().min(1),
    }),
    z.object({
      id: clientIdSchema.optional(),
      groupId: z.string().min(1),
      url: httpUrlSchema,
      title: z.string().trim().max(500).optional(),
    }),
  ])
  .meta({ id: 'CreateDashboardItemRequest' });
export type CreateItemRequest = z.infer<typeof createItemRequestSchema>;

export const updateItemRequestSchema = z
  .object({
    color: dashboardColorSchema.nullable(),
    /** Move the link to another group (appended at the end). */
    groupId: z.string().min(1),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateDashboardItemRequest' });
export type UpdateItemRequest = z.infer<typeof updateItemRequestSchema>;

/** New order of all tabs (must list every tab exactly once). */
export const reorderTabsRequestSchema = z
  .object({ tabIds: z.array(z.string().min(1)).min(1).max(1000) })
  .meta({ id: 'ReorderDashboardTabsRequest' });
export type ReorderTabsRequest = z.infer<typeof reorderTabsRequestSchema>;

/**
 * Column layout of one tab: `columns[i]` lists the group ids of column i+1 from top to
 * bottom. Must list every group of the tab exactly once.
 */
export const tabLayoutRequestSchema = z
  .object({
    columns: z
      .array(z.array(z.string().min(1)).max(1000))
      .min(1)
      .max(DASHBOARD_MAX_COLUMNS),
  })
  .meta({ id: 'DashboardTabLayoutRequest' });
export type TabLayoutRequest = z.infer<typeof tabLayoutRequestSchema>;

/**
 * Order of the links in a group. Links of other groups listed here are moved into this group;
 * links of this group that are not listed keep their relative order after the listed ones.
 */
export const groupItemsRequestSchema = z
  .object({ itemIds: z.array(z.string().min(1)).max(5000) })
  .meta({ id: 'DashboardGroupItemsRequest' });
export type GroupItemsRequest = z.infer<typeof groupItemsRequestSchema>;

export const fromCollectionsRequestSchema = z
  .object({
    collectionIds: z.array(z.string().min(1)).min(1).max(100),
    /**
     * `tabs` (default): each collection becomes a tab, its sub-collections groups.
     * `oneTab`: one new tab named `tabName`, each collection (with its sub-collections) a group.
     */
    mode: z.enum(['tabs', 'oneTab']).optional(),
    tabName: nameSchema.optional(),
    /**
     * Mode `tabs`: name of the group for the bookmarks lying directly in a collection that also
     * has sub-collections, e.g. "More links" (default: the collection's name).
     */
    looseGroupName: nameSchema.optional(),
  })
  .meta({ id: 'DashboardFromCollectionsRequest' });
export type FromCollectionsRequest = z.infer<typeof fromCollectionsRequestSchema>;

export const fromCollectionsResponseSchema = z
  .object({
    tabsCreated: z.number().int().nonnegative(),
    groupsCreated: z.number().int().nonnegative(),
    itemsCreated: z.number().int().nonnegative(),
    /** Id of the first created tab, to switch to it. */
    firstTabId: z.string().nullable(),
  })
  .meta({ id: 'DashboardFromCollectionsResult' });
export type FromCollectionsResponse = z.infer<typeof fromCollectionsResponseSchema>;
