import { z } from 'zod';
import { readStateSchema } from './bookmark.js';

export const READER_FONTS = ['serif', 'sans', 'mono'] as const;
export const READER_WIDTHS = ['narrow', 'medium', 'wide'] as const;
export const READER_THEMES = ['auto', 'light', 'sepia', 'dark'] as const;
export const READER_FONT_SIZE_MIN = 14;
export const READER_FONT_SIZE_MAX = 28;
export const READER_FONT_SIZE_DEFAULT = 19;

export const readerFontSchema = z.enum(READER_FONTS);
export const readerWidthSchema = z.enum(READER_WIDTHS);
export const readerThemeSchema = z.enum(READER_THEMES);

/** The reader view of an archived page (ADR 0033). */
export const readerResponseSchema = z
  .object({
    title: z.string(),
    /** Author and site as found on the page, e.g. "Ada Lovelace · Example News". */
    byline: z.string().nullable(),
    lang: z.string().nullable(),
    /** Article HTML, sanitized on the server against an allowlist (no scripts, no styles). */
    html: z.string(),
    words: z.number().int().min(0),
    /** Estimated reading time (about 220 words per minute). */
    minutes: z.number().int().min(1),
    /** Saved scroll position, 0–1. */
    progress: z.number().min(0).max(1),
    readState: readStateSchema,
    url: z.string(),
    archivedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'ReaderResponse' });
export type ReaderResponse = z.infer<typeof readerResponseSchema>;

export const readingProgressRequestSchema = z
  .object({ progress: z.number().min(0).max(1) })
  .meta({ id: 'ReadingProgressRequest' });
