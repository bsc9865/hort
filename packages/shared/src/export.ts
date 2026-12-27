import { z } from 'zod';
import {
  bookmarkSourceSchema,
  bookmarkStatusSchema,
  bookmarkTypeSchema,
  readStateSchema,
  tagOriginSchema,
} from './bookmark.js';
import { DASHBOARD_NAME_MAX, dashboardColorSchema, groupSortModeSchema } from './dashboard.js';
import { localeSchema } from './locale.js';
import { ruleActionSchema } from './rule.js';

/**
 * Hort's complete, versioned export format ("hort-export", version 1).
 *
 * Compatibility promise: every future Hort version can import version 1 files. New versions
 * may add fields; consumers must ignore unknown fields. Ids are references *within the file*
 * only – importers assign new ids. Timestamps are ISO 8601 (UTC). See docs/export-format.md.
 */
export const EXPORT_FORMAT = 'hort-export';
export const EXPORT_VERSION = 1;

const id = z.string().min(1).max(200);
const timestamp = z.iso.datetime();

export const exportTagSchema = z.object({
  id,
  parentId: id.nullable(),
  name: z.string().min(1).max(100),
  color: z.string().max(50).nullable(),
  createdAt: timestamp,
});

export const exportCollectionSchema = z.object({
  id,
  parentId: id.nullable(),
  name: z.string().min(1).max(200),
  icon: z.string().max(100).nullable(),
  color: z.string().max(50).nullable(),
  sortOrder: z.number().int(),
  isSmart: z.boolean(),
  smartQuery: z.string().max(10_000).nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const exportBookmarkSchema = z.object({
  id,
  url: z.string().min(1).max(2048),
  title: z.string().max(500),
  description: z.string().max(2000),
  note: z.string().max(100_000),
  type: bookmarkTypeSchema,
  status: bookmarkStatusSchema,
  readState: readStateSchema,
  pinned: z.boolean(),
  source: bookmarkSourceSchema,
  openCount: z.number().int().nonnegative(),
  lastOpenedAt: timestamp.nullable(),
  trashedAt: timestamp.nullable(),
  /** Reminder date (since Hort 2026-11); older files have none. */
  remindAt: timestamp.nullable().optional(),
  /** AI summary of the archived page (since Hort 2026-11; ADR 0063). */
  summary: z
    .object({ text: z.string().max(20_000), model: z.string().max(200), createdAt: timestamp })
    .optional(),
  /** The page is watched for changes (since Hort 2026-11; ADR 0055). */
  watched: z.boolean().optional(),
  /**
   * Uploaded file (since Hort 2026-11, ADR 0060): its metadata; the file itself is in the data
   * directory (`uploads/<contentHash>`) and in the backup ZIP, not in this export.
   */
  file: z
    .object({
      name: z.string().max(255),
      mimeType: z.string().max(255),
      size: z.number().int().nonnegative(),
      contentHash: z.string().regex(/^[0-9a-f]{64}$/),
      /** Main color of an image (since Hort 2026-11, ADR 0072). */
      color: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .optional(),
    })
    .optional(),
  createdAt: timestamp,
  updatedAt: timestamp,
  tags: z.array(z.object({ tagId: id, origin: tagOriginSchema, confirmed: z.boolean() })),
  collections: z.array(z.object({ collectionId: id, sortOrder: z.number().int() })),
  /**
   * Archive metadata (since Hort 2026-11, informational): which snapshot files existed. The
   * files themselves are in the data directory (`archive/`), not in this export; importers
   * ignore this field.
   */
  archive: z
    .object({
      archivedAt: timestamp.nullable(),
      finalUrl: z.string().max(4096).nullable(),
      title: z.string().max(1000).nullable(),
      snapshots: z.array(
        z.object({
          kind: z.string().max(50),
          mimeType: z.string().max(100),
          size: z.number().int().nonnegative(),
          contentHash: z.string().max(128),
        }),
      ),
    })
    .optional(),
});

/** Highlights (since Hort 2026-11); optional so older files stay valid. */
export const exportHighlightSchema = z.object({
  bookmarkId: id,
  text: z.string().min(1).max(5000),
  prefix: z.string().max(64),
  suffix: z.string().max(64),
  position: z.number().int().nonnegative(),
  color: z.enum(['yellow', 'green', 'blue', 'pink', 'purple']),
  note: z.string().max(10_000),
  createdAt: timestamp,
  updatedAt: timestamp,
  /** Spaced repetition state (since Hort 2026-11, ADR 0058); absent = never reviewed. */
  review: z
    .object({
      dueAt: timestamp,
      intervalDays: z.number().int().min(1).max(3650),
      ease: z.number().int().min(130).max(1000),
      reps: z.number().int().min(0),
    })
    .optional(),
});

/**
 * Rules (ADR 0045, since Hort 2026-11); optional so older files stay valid. Collection and
 * group ids in actions refer to this file.
 */
export const exportRuleSchema = z.object({
  name: z.string().min(1).max(200),
  query: z.string().min(1).max(1000),
  onSave: z.boolean(),
  onSchedule: z.boolean(),
  enabled: z.boolean(),
  actions: z.array(ruleActionSchema).max(10),
  createdAt: timestamp,
});

export const exportDashboardItemSchema = z.object({
  bookmarkId: id,
  color: dashboardColorSchema.nullable(),
  sortOrder: z.number().int(),
});

export const exportDashboardGroupSchema = z.object({
  id,
  name: z.string().min(1).max(DASHBOARD_NAME_MAX),
  color: dashboardColorSchema.nullable(),
  column: z.number().int().min(1).max(6),
  sortOrder: z.number().int(),
  sortMode: groupSortModeSchema,
  items: z.array(exportDashboardItemSchema),
});

export const exportDashboardTabSchema = z.object({
  id,
  name: z.string().min(1).max(DASHBOARD_NAME_MAX),
  color: dashboardColorSchema.nullable(),
  columns: z.number().int().min(1).max(6),
  sortOrder: z.number().int(),
  groups: z.array(exportDashboardGroupSchema),
});

export const exportV1Schema = z
  .object({
    format: z.literal(EXPORT_FORMAT),
    version: z.literal(EXPORT_VERSION),
    exportedAt: timestamp,
    app: z.object({ name: z.string(), version: z.string() }),
    account: z.object({
      locale: localeSchema,
      settings: z.record(z.string(), z.unknown()),
    }),
    tags: z.array(exportTagSchema),
    collections: z.array(exportCollectionSchema),
    bookmarks: z.array(exportBookmarkSchema),
    dashboard: z.object({ tabs: z.array(exportDashboardTabSchema) }),
    highlights: z.array(exportHighlightSchema).optional(),
    rules: z.array(exportRuleSchema).optional(),
  })
  .meta({ id: 'HortExportV1' });

export type ExportV1 = z.infer<typeof exportV1Schema>;
export type ExportBookmark = z.infer<typeof exportBookmarkSchema>;
export type ExportTag = z.infer<typeof exportTagSchema>;
export type ExportHighlight = z.infer<typeof exportHighlightSchema>;
export type ExportRule = z.infer<typeof exportRuleSchema>;
export type ExportCollection = z.infer<typeof exportCollectionSchema>;
export type ExportDashboardTab = z.infer<typeof exportDashboardTabSchema>;

export const EXPORT_FORMATS = ['json', 'html', 'csv', 'markdown', 'obsidian'] as const;
export const exportFormatSchema = z.enum(EXPORT_FORMATS);
export type ExportFormat = z.infer<typeof exportFormatSchema>;

/** Folder structure of the Netscape HTML export. */
export const HTML_EXPORT_STRUCTURES = ['collections', 'cockpit'] as const;
export const htmlExportStructureSchema = z.enum(HTML_EXPORT_STRUCTURES);
export type HtmlExportStructure = z.infer<typeof htmlExportStructureSchema>;
