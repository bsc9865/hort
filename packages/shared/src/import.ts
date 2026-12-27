import { z } from 'zod';

/** Largest accepted import file (browser exports with tens of thousands of bookmarks fit easily). */
export const IMPORT_MAX_BYTES = 50 * 1024 * 1024;

/** File formats the import recognizes (by content, ADR 0037). */
export const IMPORT_FORMATS = [
  'netscape',
  'hort',
  'raindrop',
  'pocket',
  'pinboard',
  'instapaper',
  /** Any CSV with a "url" column, Hort's own CSV export included. */
  'csv',
  'linkwarden',
  'karakeep',
  'omnivore',
  /** Exports of social services (ADR 0068). */
  'twitter',
  'reddit',
  'youtube',
  'hackernews',
] as const;
export const importFormatSchema = z.enum(IMPORT_FORMATS);

/**
 * Why a file could not be imported: sent as the `file` issue of an INVALID_IMPORT_FILE error,
 * so the app can say what is wrong instead of one message for every case.
 */
export const IMPORT_FAILURE_REASONS = [
  /** Neither a known export nor bookmarks HTML (a picture, a text file …). */
  'not_bookmarks',
  /** A recognized export without a single bookmark. */
  'no_bookmarks',
  'invalid_json',
  'unknown_json',
  /** A CSV file whose columns match no known export. */
  'unknown_csv',
  /** A known format, but not the structure that service writes. */
  'invalid_structure',
  'hort_version',
  /** A Hort export that is damaged or incomplete. */
  'hort_invalid',
  'zip_unreadable',
  /** An archive without a supported export, encrypted or with unsupported compression. */
  'zip_unsupported',
  'zip_too_large',
  /** Hacker News: the user has no favorites (or does not exist). */
  'no_favorites',
] as const;
export type ImportFailureReason = (typeof IMPORT_FAILURE_REASONS)[number];
export const isImportFailureReason = (value: string): value is ImportFailureReason =>
  (IMPORT_FAILURE_REASONS as readonly string[]).includes(value);
export type ImportFormat = z.infer<typeof importFormatSchema>;

export const importResultSchema = z
  .object({
    /** The recognized format of the file. */
    format: importFormatSchema,
    /** Bookmarks created. */
    created: z.number().int().nonnegative(),
    /** Skipped because the URL is already saved (normalized comparison). */
    duplicatesSkipped: z.number().int().nonnegative(),
    /** Entries for the same URL inside the file merged into one bookmark (several collections). */
    merged: z.number().int().nonnegative(),
    /** Entries skipped because the address is not http(s) (e.g. bookmarklets), invalid or missing (text notes). */
    invalidSkipped: z.number().int().nonnegative(),
    collectionsCreated: z.number().int().nonnegative(),
    tagsCreated: z.number().int().nonnegative(),
    /** Cockpit tabs restored from a Hort JSON export (0 for other formats). */
    tabsCreated: z.number().int().nonnegative(),
  })
  .meta({ id: 'ImportResult' });
export type ImportResult = z.infer<typeof importResultSchema>;

export const hackerNewsImportRequestSchema = z
  .object({
    /** Hacker News user name whose public favorites are imported. */
    username: z
      .string()
      .trim()
      .regex(/^[\w-]{2,15}$/),
    skipDuplicates: z.boolean().default(true),
  })
  .meta({ id: 'HackerNewsImportRequest' });
