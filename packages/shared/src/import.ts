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
