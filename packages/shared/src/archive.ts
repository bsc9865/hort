import { z } from 'zod';

/**
 * Archive of a bookmark (ADR 0032):
 * - `pending`: queued or running,
 * - `done`: snapshots stored,
 * - `failed`: the page could not be captured (`reason`),
 * - `skipped`: not archived on purpose (`noarchive`, excluded domain, blocked address).
 */
export const ARCHIVE_STATES = ['pending', 'done', 'failed', 'skipped'] as const;
export const archiveStateSchema = z.enum(ARCHIVE_STATES);
export type ArchiveState = z.infer<typeof archiveStateSchema>;

/** Parts of a snapshot: single-file HTML, reader view (HTML), first-screen screenshot, PDF. */
export const SNAPSHOT_KINDS = ['html', 'readable', 'screenshot', 'pdf'] as const;
export const snapshotKindSchema = z.enum(SNAPSHOT_KINDS);
export type SnapshotKind = z.infer<typeof snapshotKindSchema>;

/** Why a page was skipped or failed (translated by clients via `archive.reasons.<reason>`). */
export const ARCHIVE_REASONS = [
  'noarchive',
  'excluded',
  'blocked',
  'timeout',
  'http_error',
  'network',
  'too_large',
  'not_html',
  'browser',
] as const;
export const archiveReasonSchema = z.enum(ARCHIVE_REASONS);
export type ArchiveReason = z.infer<typeof archiveReasonSchema>;

export const archiveInfoSchema = z
  .object({
    state: archiveStateSchema,
    reason: archiveReasonSchema.nullable(),
    /** HTTP status of a failed page, if any. */
    httpStatus: z.number().int().nullable(),
    archivedAt: z.iso.datetime().nullable(),
    /** Bytes of all snapshot files. */
    size: z.number().int().min(0),
    /** A reader view exists (the page had an article to extract). */
    readable: z.boolean().default(false),
  })
  .meta({ id: 'ArchiveInfo' });
export type ArchiveInfo = z.infer<typeof archiveInfoSchema>;

export const snapshotSchema = z
  .object({
    id: z.string(),
    kind: snapshotKindSchema,
    mimeType: z.string(),
    size: z.number().int().min(0),
    /** SHA-256 of the content (detects page changes later). */
    contentHash: z.string(),
    createdAt: z.iso.datetime(),
    /** Same-origin URL that serves the content (needs sign-in or a token). */
    url: z.string(),
  })
  .meta({ id: 'Snapshot' });
export type Snapshot = z.infer<typeof snapshotSchema>;

export const snapshotListResponseSchema = z
  .object({
    archive: archiveInfoSchema.nullable(),
    /** The page as captured. */
    finalUrl: z.string().nullable(),
    /** Title of the readable view. */
    title: z.string().nullable(),
    items: z.array(snapshotSchema),
  })
  .meta({ id: 'SnapshotListResponse' });
export type SnapshotListResponse = z.infer<typeof snapshotListResponseSchema>;

export const archiveSummarySchema = z
  .object({
    /** False when the administrator turned archiving off (`ARCHIVE=false`) or no browser exists. */
    available: z.boolean(),
    counts: z.object({
      done: z.number().int().min(0),
      pending: z.number().int().min(0),
      failed: z.number().int().min(0),
      skipped: z.number().int().min(0),
      /** Bookmarks without an archive (trash excluded). */
      none: z.number().int().min(0),
    }),
    /** Bytes used by the user's snapshots. */
    bytes: z.number().int().min(0),
  })
  .meta({ id: 'ArchiveSummary' });
export type ArchiveSummary = z.infer<typeof archiveSummarySchema>;

export const runArchiveResponseSchema = z
  .object({ scheduled: z.number().int().min(0) })
  .meta({ id: 'RunArchiveResponse' });

/** Largest page the extension may send (the JSON request limit is 4 MB). */
export const ARCHIVE_PAGE_MAX = 3_900_000;

/** A page as the browser shows it, for pages behind a login (ADR 0095). */
export const archivePageRequestSchema = z
  .object({ html: z.string().min(1).max(ARCHIVE_PAGE_MAX) })
  .meta({ id: 'ArchivePageRequest' });
export type ArchivePageRequest = z.infer<typeof archivePageRequestSchema>;
