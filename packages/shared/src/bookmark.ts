import { clientIdSchema } from './client-id.js';
import { httpUrlSchema } from './url.js';
import { z } from 'zod';
import { collectionIdListSchema } from './collection.js';
import { archiveInfoSchema } from './archive.js';
import { linkCheckSchema } from './link-check.js';
import { pageWatchSchema } from './watch.js';
import { bookmarkSummarySchema } from './ai.js';
import { tagListSchema } from './tag.js';
import { hexColorSchema } from './color.js';

export const BOOKMARK_TYPES = ['link', 'note', 'image', 'file', 'pdf'] as const;
export const bookmarkTypeSchema = z.enum(BOOKMARK_TYPES);
export type BookmarkType = z.infer<typeof bookmarkTypeSchema>;

/** `catalog` = kept but rarely used (outside the cockpit); `trashed` = in the trash. */
export const BOOKMARK_STATUSES = ['active', 'catalog', 'trashed'] as const;
export const bookmarkStatusSchema = z.enum(BOOKMARK_STATUSES);
export type BookmarkStatus = z.infer<typeof bookmarkStatusSchema>;

export const READ_STATES = ['unread', 'reading', 'read'] as const;
export const readStateSchema = z.enum(READ_STATES);
export type ReadState = z.infer<typeof readStateSchema>;

export const BOOKMARK_SOURCES = ['web', 'extension', 'import', 'email', 'api', 'share'] as const;
export const bookmarkSourceSchema = z.enum(BOOKMARK_SOURCES);
export type BookmarkSource = z.infer<typeof bookmarkSourceSchema>;

/** Who attached a tag: the user, an AI suggestion or an automation rule. */
export const TAG_ORIGINS = ['user', 'ai', 'rule'] as const;
export const tagOriginSchema = z.enum(TAG_ORIGINS);
export type TagOrigin = z.infer<typeof tagOriginSchema>;

/** Progress of the background job that fetches favicon, preview image and missing metadata. */
export const METADATA_STATES = ['pending', 'done', 'failed'] as const;
export const metadataStateSchema = z.enum(METADATA_STATES);
export type MetadataState = z.infer<typeof metadataStateSchema>;

export const BOOKMARK_TITLE_MAX = 500;
export const BOOKMARK_DESCRIPTION_MAX = 2000;
export const BOOKMARK_NOTE_MAX = 100_000;

/** Statuses a client may set directly; trashing goes through DELETE. */
export const editableBookmarkStatusSchema = z.enum(['active', 'catalog']);

/** Largest upload by default (ADR 0060); the admin can change it with UPLOAD_MAX_MB. */
export const UPLOAD_MAX_MB_DEFAULT = 25;

export const bookmarkFileSchema = z
  .object({
    name: z.string(),
    mimeType: z.string(),
    size: z.number().int().nonnegative(),
    /** Same-origin download/view URL (owner only). */
    url: z.string(),
    /** Main color of an image (ADR 0072), e.g. "#2563eb"; null until known or for non-images. */
    color: z.union([hexColorSchema, z.null()]).default(null),
  })
  .meta({ id: 'BookmarkFile' });
export type BookmarkFile = z.infer<typeof bookmarkFileSchema>;

export const bookmarkSchema = z
  .object({
    id: z.string(),
    url: z.string(),
    title: z.string(),
    description: z.string(),
    /** Markdown. */
    note: z.string(),
    type: bookmarkTypeSchema,
    status: bookmarkStatusSchema,
    readState: readStateSchema,
    pinned: z.boolean(),
    source: bookmarkSourceSchema,
    /** Same-origin URL of the cached favicon (`/api/assets/…`), or null. */
    faviconUrl: z.string().nullable(),
    /** Same-origin URL of the cached preview image, or null. */
    previewImageUrl: z.string().nullable(),
    metadataState: metadataStateSchema,
    /** Tag names, sorted alphabetically. */
    tags: z.array(z.string()),
    /**
     * Tags the AI suggested and the user has neither accepted nor rejected yet (ADR 0048).
     * Not part of `tags`: they are not used anywhere until accepted. Empty without AI.
     */
    suggestedTags: z.array(z.string()).default([]),
    /** Collections the bookmark is in, as paths like "Work / Tools". */
    collectionPaths: z.array(z.string()),
    /** The same collections with ids, sorted by path. */
    collections: z.array(z.object({ id: z.string(), path: z.string() })),
    /**
     * Cockpit groups this bookmark is placed in. While the bookmark is in the catalog the
     * placements are hidden in the cockpit but kept, so "back to cockpit" restores them.
     */
    cockpitPlacements: z.array(
      z.object({
        tabId: z.string(),
        tabName: z.string(),
        groupId: z.string(),
        groupName: z.string(),
      }),
    ),
    /** Latest result of the dead link checker; null until checked. */
    linkCheck: linkCheckSchema.nullable(),
    /** Archive state; null until the bookmark was queued for archiving. */
    archive: archiveInfoSchema.nullable(),
    /** Saved reading position in the reader view (0–1); null if never opened there. */
    readProgress: z.number().min(0).max(1).nullable(),
    openCount: z.number().int().nonnegative(),
    lastOpenedAt: z.iso.datetime().nullable(),
    /** When the bookmark was moved to the trash; null outside the trash. */
    trashedAt: z.iso.datetime().nullable(),
    /** Reminder: the bookmark resurfaces on this date (ADR 0051); null = none. */
    remindAt: z.iso.datetime().nullable().default(null),
    /** The uploaded file of `image`, `pdf` and `file` bookmarks (ADR 0060); null for others. */
    file: z.union([bookmarkFileSchema, z.null()]).default(null),
    /** AI summary of the archived page (ADR 0063); null until one was made. */
    summary: z.union([bookmarkSummarySchema, z.null()]).default(null),
    /** Change detection (ADR 0055); null when the page is not watched. */
    watch: z.union([pageWatchSchema, z.null()]).default(null),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Bookmark' });
export type Bookmark = z.infer<typeof bookmarkSchema>;

/** A reminder date: ISO date-time with offset, e.g. 2026-12-24T08:00:00.000Z. */
export const remindAtSchema = z.iso.datetime({ offset: true });

/** A note: a bookmark without a web address (ADR 0060). */
export const createNoteRequestSchema = z
  .object({
    id: clientIdSchema.optional(),
    title: z.string().trim().min(1).max(BOOKMARK_TITLE_MAX),
    /** Markdown. */
    note: z.string().max(BOOKMARK_NOTE_MAX).default(''),
    tags: tagListSchema.optional(),
    collectionIds: collectionIdListSchema.optional(),
  })
  .meta({ id: 'CreateNoteRequest' });
export type CreateNoteRequest = z.infer<typeof createNoteRequestSchema>;

export const createBookmarkRequestSchema = z
  .object({
    id: clientIdSchema.optional(),
    url: httpUrlSchema,
    /** Empty or omitted: filled from the page by the metadata job. */
    title: z.string().trim().max(BOOKMARK_TITLE_MAX).optional(),
    description: z.string().trim().max(BOOKMARK_DESCRIPTION_MAX).optional(),
    note: z.string().max(BOOKMARK_NOTE_MAX).optional(),
    status: editableBookmarkStatusSchema.optional(),
    source: bookmarkSourceSchema.optional(),
    /** Tag names; existing tags are reused case-insensitively, new ones are created. */
    tags: tagListSchema.optional(),
    /** Collections to put the bookmark in (ids of your collections). */
    collectionIds: collectionIdListSchema.optional(),
    /** Reminder date (ISO date-time). */
    remindAt: remindAtSchema.optional(),
    /** Watch the page for changes (checked weekly, ADR 0055). */
    watchChanges: z.boolean().optional(),
  })
  .meta({ id: 'CreateBookmarkRequest' });
export type CreateBookmarkRequest = z.infer<typeof createBookmarkRequestSchema>;

export const updateBookmarkRequestSchema = z
  .object({
    url: httpUrlSchema,
    title: z.string().trim().max(BOOKMARK_TITLE_MAX),
    description: z.string().trim().max(BOOKMARK_DESCRIPTION_MAX),
    note: z.string().max(BOOKMARK_NOTE_MAX),
    status: editableBookmarkStatusSchema,
    readState: readStateSchema,
    pinned: z.boolean(),
    /** Replaces the bookmark's tags. */
    tags: tagListSchema,
    /** Replaces the bookmark's collections. */
    collectionIds: collectionIdListSchema,
    /** Sets the reminder; null removes it. */
    remindAt: remindAtSchema.nullable(),
    /** Starts or stops watching the page for changes. */
    watchChanges: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { error: 'At least one field is required' })
  .meta({ id: 'UpdateBookmarkRequest' });
export type UpdateBookmarkRequest = z.infer<typeof updateBookmarkRequestSchema>;

export const BOOKMARK_PAGE_SIZE_MAX = 100;

export const SEARCH_QUERY_MAX = 1000;

export const SEARCH_MODES = ['all', 'text', 'content', 'meaning'] as const;
export const searchModeSchema = z.enum(SEARCH_MODES);
export type SearchMode = z.infer<typeof searchModeSchema>;

/** How a search hit was found: in its own text, in the archived page, or by meaning. */
export const MATCH_KINDS = ['text', 'content', 'meaning'] as const;
export const matchKindSchema = z.enum(MATCH_KINDS);
export type MatchKind = z.infer<typeof matchKindSchema>;

/**
 * Orders of a library listing (ADR 0106): newest or oldest saved first, by title or website
 * (A–Z), or most often / most recently opened first (the open counter, ADR 0049).
 */
export const BOOKMARK_SORTS = [
  'newest',
  'oldest',
  'title',
  'site',
  'mostOpened',
  'lastOpened',
] as const;
export const bookmarkSortSchema = z.enum(BOOKMARK_SORTS);
export type BookmarkSort = z.infer<typeof bookmarkSortSchema>;

export const bookmarkListQuerySchema = z.object({
  /** Opaque: pass `nextCursor` of the previous page. */
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(BOOKMARK_PAGE_SIZE_MAX).default(50),
  /** Omitted: all bookmarks except trashed ones. Ignored when `q` is given (use `is:`). */
  status: bookmarkStatusSchema.optional(),
  /**
   * Shortcut used by the web app: `library` = active bookmarks, `catalog` = the catalog,
   * `trash` = the trash.
   * `status` takes precedence; ignored when `q` is given.
   */
  view: z.enum(['library', 'catalog', 'trash']).optional(),
  /**
   * Only bookmarks in this collection or one of its sub-collections; for a smart list, the
   * results of its saved search. Ignored with `q`.
   */
  collectionId: z.string().max(64).optional(),
  /**
   * Search query (see docs/search.md): words, "phrases", -exclusions, tag:, site:, in:,
   * is:, before:, after:. With text, results are ranked by relevance.
   */
  q: z.string().max(SEARCH_QUERY_MAX).optional(),
  /**
   * Bookmarks similar in meaning to this one, most similar first (needs semantic search, ADR
   * 0047; empty while the bookmark is not indexed yet). Takes precedence over everything else.
   */
  similarTo: z.string().max(64).optional(),
  /**
   * Where the words of `q` are looked for: `all` (default), `text` (title, tags, address,
   * description, note), `content` (archived page and file text) or `meaning` (semantic search
   * only; empty without it).
   */
  mode: searchModeSchema.optional(),
  /**
   * Order of a listing (library, catalog, trash, collection); default `newest`. Search results
   * keep their relevance order and smart lists their own.
   */
  sort: bookmarkSortSchema.optional(),
});
export type BookmarkListQuery = z.infer<typeof bookmarkListQuerySchema>;

export const searchHighlightSchema = z.object({
  /** Title with U+0002 … U+0003 around matches. */
  title: z.string().nullable(),
  description: z.string().nullable(),
  /** Excerpt of the archived page text around the matches (null if none matched there). */
  content: z.string().nullable().optional(),
});
export type SearchHighlight = z.infer<typeof searchHighlightSchema>;

export const bookmarkListResponseSchema = z
  .object({
    items: z.array(bookmarkSchema),
    nextCursor: z.string().nullable(),
    /** Number of matches (search) or of bookmarks in the listing; null only from older servers. */
    total: z.number().int().nonnegative().nullable(),
    /** Highlighted matches per bookmark id (searches with text only). */
    highlights: z.record(z.string(), searchHighlightSchema),
    /**
     * Searches with text when semantic search is on (ADR 0047): true when meaning was part of
     * the ranking; `semanticIds` lists the results found by meaning only.
     */
    semantic: z.boolean().optional(),
    semanticIds: z.array(z.string()).optional(),
    /** Searches with text: how each result was found (docs/DESIGN.md, ADR 0089). */
    matchKinds: z.record(z.string(), matchKindSchema).optional(),
    /** Searches: how long the search took on the server, in milliseconds. */
    tookMs: z.number().int().nonnegative().optional(),
  })
  .meta({ id: 'BookmarkList' });
export type BookmarkListResponse = z.infer<typeof bookmarkListResponseSchema>;

export const linkPreviewRequestSchema = z
  .object({ url: httpUrlSchema })
  .meta({ id: 'LinkPreviewRequest' });
export type LinkPreviewRequest = z.infer<typeof linkPreviewRequestSchema>;

export const linkPreviewResponseSchema = z
  .object({
    /** URL after redirects. */
    finalUrl: z.string(),
    title: z.string().nullable(),
    description: z.string().nullable(),
    faviconUrl: z.string().nullable(),
    previewImageUrl: z.string().nullable(),
    /** Set when the user already saved this URL (normalized comparison, also in the trash). */
    existingBookmarkId: z.string().nullable(),
    /** The saved one is in the trash (it can be restored instead of saved twice). */
    existingInTrash: z.boolean().default(false),
  })
  .meta({ id: 'LinkPreview' });
export type LinkPreviewResponse = z.infer<typeof linkPreviewResponseSchema>;

export const bookmarkLookupQuerySchema = z
  .object({ url: httpUrlSchema })
  .meta({ id: 'BookmarkLookupQuery' });
export type BookmarkLookupQuery = z.infer<typeof bookmarkLookupQuerySchema>;

export const bookmarkLookupResponseSchema = z
  .object({
    /** The saved bookmark with this URL (normalized comparison, trash excluded), or null. */
    bookmark: bookmarkSchema.nullable(),
  })
  .meta({ id: 'BookmarkLookup' });
export type BookmarkLookupResponse = z.infer<typeof bookmarkLookupResponseSchema>;
