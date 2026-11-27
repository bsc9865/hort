import { z } from 'zod';

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;
export const highlightColorSchema = z.enum(HIGHLIGHT_COLORS);
export type HighlightColor = z.infer<typeof highlightColorSchema>;

export const HIGHLIGHT_TEXT_MAX = 5000;
export const HIGHLIGHT_CONTEXT_MAX = 64;
export const HIGHLIGHT_NOTE_MAX = 10_000;
export const HIGHLIGHT_PAGE_SIZE_MAX = 100;

/**
 * A highlight in the reader view (ADR 0035). It is anchored to the article text, not to a
 * snapshot: the quoted text with some context before and after (W3C TextQuoteSelector) plus
 * its character offset as a hint (TextPositionSelector), so it survives re-archiving.
 */
export const highlightSchema = z
  .object({
    id: z.string(),
    bookmarkId: z.string(),
    text: z.string(),
    prefix: z.string(),
    suffix: z.string(),
    /** Offset of `text` in the article's plain text when it was created. */
    position: z.number().int().min(0),
    color: highlightColorSchema,
    /** Markdown. */
    note: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Highlight' });
export type Highlight = z.infer<typeof highlightSchema>;

export const createHighlightRequestSchema = z
  .object({
    text: z.string().min(1).max(HIGHLIGHT_TEXT_MAX),
    prefix: z.string().max(HIGHLIGHT_CONTEXT_MAX).default(''),
    suffix: z.string().max(HIGHLIGHT_CONTEXT_MAX).default(''),
    position: z.number().int().min(0).max(10_000_000),
    color: highlightColorSchema.default('yellow'),
    note: z.string().max(HIGHLIGHT_NOTE_MAX).default(''),
  })
  .meta({ id: 'CreateHighlightRequest' });
// Clients send every field (the OpenAPI schema lists the defaulted ones as required).
export type CreateHighlightRequest = z.infer<typeof createHighlightRequestSchema>;

export const updateHighlightRequestSchema = z
  .object({
    color: highlightColorSchema,
    note: z.string().max(HIGHLIGHT_NOTE_MAX),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateHighlightRequest' });
export type UpdateHighlightRequest = z.infer<typeof updateHighlightRequestSchema>;

export const highlightListResponseSchema = z
  .object({ items: z.array(highlightSchema) })
  .meta({ id: 'HighlightList' });

/** A highlight with the bookmark it belongs to (global list). */
export const highlightWithBookmarkSchema = highlightSchema
  .extend({
    bookmark: z.object({ id: z.string(), title: z.string(), url: z.string() }),
  })
  .meta({ id: 'HighlightWithBookmark' });
export type HighlightWithBookmark = z.infer<typeof highlightWithBookmarkSchema>;

export const allHighlightsQuerySchema = z.object({
  /** Words that must occur in the highlighted text or its note (case-insensitive). */
  q: z.string().max(500).optional(),
  color: highlightColorSchema.optional(),
  /** The last id of the previous page (newest first). */
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(HIGHLIGHT_PAGE_SIZE_MAX).default(50),
});

export const allHighlightsResponseSchema = z
  .object({
    items: z.array(highlightWithBookmarkSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'AllHighlights' });
export type AllHighlightsResponse = z.infer<typeof allHighlightsResponseSchema>;
