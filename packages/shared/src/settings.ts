import { z } from 'zod';
import {
  READER_FONT_SIZE_DEFAULT,
  READER_FONT_SIZE_MAX,
  READER_FONT_SIZE_MIN,
  readerFontSchema,
  readerThemeSchema,
  readerWidthSchema,
} from './reader.js';
import { bookmarkSortSchema } from './bookmark.js';
import { mailDigestSchema } from './mail.js';
import { CATALOG_SUGGEST_MONTHS_DEFAULT, CATALOG_SUGGEST_MONTHS_MAX } from './usage.js';

/** Days after which trashed bookmarks are deleted for good; 0 = never. */
export const TRASH_RETENTION_DEFAULT_DAYS = 30;
export const TRASH_RETENTION_MAX_DAYS = 3650;
/** Most domains on the "never archive" list. */
export const ARCHIVE_EXCLUDED_MAX = 200;
/** Own CSS for the web app (ADR 0059). */
export const CUSTOM_CSS_MAX = 20_000;

/**
 * Per-user settings stored on the server (users.settings JSON). Unknown keys in the stored JSON
 * are kept but not exposed; missing keys fall back to their defaults.
 */
/** Layouts of the library list (ADR 0091). */
export const LIBRARY_LAYOUTS = ['compact', 'list', 'cards', 'moodboard'] as const;
export const libraryLayoutSchema = z.enum(LIBRARY_LAYOUTS);
export type LibraryLayout = z.infer<typeof libraryLayoutSchema>;

/** How a listing is shown and ordered (ADR 0106); unset parts follow the general view. */
export const listingViewSchema = z
  .object({
    layout: libraryLayoutSchema.optional(),
    sort: bookmarkSortSchema.optional(),
  })
  .strict();
export type ListingView = z.infer<typeof listingViewSchema>;
/** Collections with a view of their own; more are not kept. */
export const COLLECTION_VIEWS_MAX = 2000;
const collectionViewsSchema = z
  .record(z.string().min(1).max(64), listingViewSchema)
  .refine((views) => Object.keys(views).length <= COLLECTION_VIEWS_MAX, {
    error: `At most ${String(COLLECTION_VIEWS_MAX)} collections`,
  });

export const tourStateSchema = z.enum(['pending', 'done']);
export type TourState = z.infer<typeof tourStateSchema>;

export const userSettingsSchema = z
  .object({
    trashRetentionDays: z
      .number()
      .int()
      .min(0)
      .max(TRASH_RETENTION_MAX_DAYS)
      .default(TRASH_RETENTION_DEFAULT_DAYS),
    /** Check saved links for dead pages in the background (ADR 0029). */
    linkCheckEnabled: z.boolean().default(true),
    /** Look up dead links without an own copy at the Wayback Machine (ADR 0061). */
    waybackLookup: z.boolean().default(false),
    /** Ask the Wayback Machine to keep a copy of every new bookmark (ADR 0097); off by default. */
    waybackSave: z.boolean().default(false),
    /** Archive new bookmarks automatically (ADR 0032). */
    archiveOnSave: z.boolean().default(true),
    /** Skip pages that ask not to be archived (`noarchive` meta tag or X-Robots-Tag). */
    archiveRespectNoarchive: z.boolean().default(true),
    /** Also store a PDF of each archived page. */
    archivePdf: z.boolean().default(false),
    /** Domains never archived (subdomains included), e.g. "bank.example". */
    archiveExcludedDomains: z.array(z.string().max(253)).max(ARCHIVE_EXCLUDED_MAX).default([]),
    /** Reader view typography (ADR 0033). */
    readerFont: readerFontSchema.default('serif'),
    readerFontSize: z
      .number()
      .int()
      .min(READER_FONT_SIZE_MIN)
      .max(READER_FONT_SIZE_MAX)
      .default(READER_FONT_SIZE_DEFAULT),
    readerWidth: readerWidthSchema.default('medium'),
    readerTheme: readerThemeSchema.default('auto'),
    /** Use the AI features the instance offers (ADR 0047); each can be turned off. */
    aiSemanticSearch: z.boolean().default(true),
    aiTagSuggestions: z.boolean().default(true),
    aiSummaries: z.boolean().default(true),
    aiChat: z.boolean().default(true),
    aiOrganize: z.boolean().default(true),
    /** Count how often and when bookmarks are opened from Hort (ADR 0049); stays on the server. */
    trackOpens: z.boolean().default(true),
    /** Suggest moving bookmarks not opened for this many months to the catalog; 0 = off. */
    catalogSuggestMonths: z
      .number()
      .int()
      .min(0)
      .max(CATALOG_SUGGEST_MONTHS_MAX)
      .default(CATALOG_SUGGEST_MONTHS_DEFAULT),
    /** E-mail digest of reminders and changed pages (ADR 0065). */
    mailDigest: mailDigestSchema.default('off'),
    /** Own CSS loaded after Hort's styles (ADR 0059); empty = none. */
    customCss: z.string().max(CUSTOM_CSS_MAX).default(''),
    /** The short introduction (ADR 0104): offered until it was taken or skipped once. */
    tour: tourStateSchema.default('pending'),
    /** The general layout and order of library listings (ADR 0106), on every device. */
    libraryView: listingViewSchema.default({}),
    /** Collections shown their own way, by collection id. */
    collectionViews: collectionViewsSchema.default({}),
  })
  .meta({ id: 'UserSettings' });
export type UserSettings = z.infer<typeof userSettingsSchema>;

export const updateUserSettingsSchema = z
  .object({
    trashRetentionDays: z.number().int().min(0).max(TRASH_RETENTION_MAX_DAYS).optional(),
    linkCheckEnabled: z.boolean().optional(),
    waybackLookup: z.boolean().optional(),
    waybackSave: z.boolean().optional(),
    archiveOnSave: z.boolean().optional(),
    archiveRespectNoarchive: z.boolean().optional(),
    archivePdf: z.boolean().optional(),
    archiveExcludedDomains: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^(?:[a-z0-9-]+\.)*[a-z0-9-]+$/, 'Domain like example.org')
          .max(253),
      )
      .max(ARCHIVE_EXCLUDED_MAX)
      .transform((domains) => [...new Set(domains.map((d) => d.replace(/^www\./, '')))])
      .optional(),
    readerFont: readerFontSchema.optional(),
    readerFontSize: z.number().int().min(READER_FONT_SIZE_MIN).max(READER_FONT_SIZE_MAX).optional(),
    readerWidth: readerWidthSchema.optional(),
    readerTheme: readerThemeSchema.optional(),
    aiSemanticSearch: z.boolean().optional(),
    aiTagSuggestions: z.boolean().optional(),
    aiSummaries: z.boolean().optional(),
    aiChat: z.boolean().optional(),
    aiOrganize: z.boolean().optional(),
    trackOpens: z.boolean().optional(),
    catalogSuggestMonths: z.number().int().min(0).max(CATALOG_SUGGEST_MONTHS_MAX).optional(),
    customCss: z.string().max(CUSTOM_CSS_MAX).optional(),
    mailDigest: mailDigestSchema.optional(),
    tour: tourStateSchema.optional(),
    libraryView: listingViewSchema.optional(),
    /** Replaces all collection views (send the whole map). */
    collectionViews: collectionViewsSchema.optional(),
  })
  .strict()
  .meta({ id: 'UpdateUserSettingsRequest' });
export type UpdateUserSettingsRequest = z.infer<typeof updateUserSettingsSchema>;

/** Reads settings from the stored JSON, ignoring invalid values (they fall back to defaults). */
export function parseUserSettings(stored: unknown): UserSettings {
  const source = typeof stored === 'object' && stored !== null ? stored : {};
  const result: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(userSettingsSchema.shape)) {
    const parsed = field.safeParse((source as Record<string, unknown>)[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return userSettingsSchema.parse(result);
}

export const emptyTrashResponseSchema = z
  .object({ deleted: z.number().int().nonnegative() })
  .meta({ id: 'EmptyTrashResponse' });
export type EmptyTrashResponse = z.infer<typeof emptyTrashResponseSchema>;
