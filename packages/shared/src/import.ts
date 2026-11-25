import { z } from 'zod';

/** Largest accepted import file (browser exports with tens of thousands of bookmarks fit easily). */
export const IMPORT_MAX_BYTES = 50 * 1024 * 1024;

export const importResultSchema = z
  .object({
    /** Bookmarks created. */
    created: z.number().int().nonnegative(),
    /** Skipped because the URL is already saved (normalized comparison). */
    duplicatesSkipped: z.number().int().nonnegative(),
    /** Entries for the same URL inside the file merged into one bookmark (several collections). */
    merged: z.number().int().nonnegative(),
    /** Entries skipped because the address is not http(s) (e.g. bookmarklets) or invalid. */
    invalidSkipped: z.number().int().nonnegative(),
    collectionsCreated: z.number().int().nonnegative(),
    tagsCreated: z.number().int().nonnegative(),
    /** Cockpit tabs restored from a Hort JSON export (0 for other formats). */
    tabsCreated: z.number().int().nonnegative(),
  })
  .meta({ id: 'ImportResult' });
export type ImportResult = z.infer<typeof importResultSchema>;
