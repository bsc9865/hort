import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  and,
  asc,
  bookmarks,
  desc,
  eq,
  highlights,
  isNull,
  lt,
  lte,
  or,
  sql,
  type HighlightRow,
} from '@hort/db';
import {
  allHighlightsQuerySchema,
  allHighlightsResponseSchema,
  createHighlightRequestSchema,
  highlightListResponseSchema,
  highlightSchema,
  nextReview,
  REVIEW_SESSION_MAX,
  reviewQueueSchema,
  reviewRequestSchema,
  reviewResultSchema,
  updateHighlightRequestSchema,
  type Highlight,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});

const listRoute = createRoute({
  method: 'get',
  path: '/bookmarks/{id}/highlights',
  tags: ['Highlights'],
  summary: 'Highlights of a bookmark',
  description: 'In reading order (by their position in the article).',
  security,
  request: { params: idParam },
  responses: {
    200: json(highlightListResponseSchema, 'The highlights.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/highlights',
  tags: ['Highlights'],
  summary: 'Highlight text in the reader view',
  description:
    'Anchored by the quoted text with up to 64 characters of context before and after, plus its offset in the article text as a hint (W3C text quote and position selectors). Highlighting the same passage again does not add a second highlight: the existing one takes the new color (and the note, if one is given) and is returned with 200.',
  security,
  request: { params: idParam, ...jsonBody(createHighlightRequestSchema) },
  responses: {
    200: json(highlightSchema, 'The passage was highlighted already: that highlight, updated.'),
    201: json(highlightSchema, 'The new highlight.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/highlights/{id}',
  tags: ['Highlights'],
  summary: 'Change color or note of a highlight',
  security,
  request: { params: idParam, ...jsonBody(updateHighlightRequestSchema) },
  responses: {
    200: json(highlightSchema, 'The updated highlight.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such highlight (NOT_FOUND).'),
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/highlights/{id}',
  tags: ['Highlights'],
  summary: 'Delete a highlight',
  security,
  request: { params: idParam },
  responses: {
    204: { description: 'Deleted.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such highlight (NOT_FOUND).'),
  },
});

const allRoute = createRoute({
  method: 'get',
  path: '/highlights',
  tags: ['Highlights'],
  summary: 'All your highlights',
  description:
    'Newest first, with the bookmark each belongs to (trash excluded). `q` filters by words in the text or note, `color` by color.',
  security,
  request: { query: allHighlightsQuerySchema },
  responses: {
    200: json(allHighlightsResponseSchema, 'One page of highlights.'),
    400: jsonError('Invalid query (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const reviewQueueRoute = createRoute({
  method: 'get',
  path: '/highlights/review',
  tags: ['Highlights'],
  summary: 'Highlights due for review',
  description:
    'Spaced repetition (ADR 0058): highlights never reviewed or whose review date has come, oldest due first, at most 20 per session (trash excluded).',
  security,
  responses: {
    200: json(reviewQueueSchema, 'Due highlights and how many are due in total.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const reviewRoute = createRoute({
  method: 'post',
  path: '/highlights/{id}/review',
  tags: ['Highlights'],
  summary: 'Grade a review',
  description:
    '`again` shows it again tomorrow; `hard`, `good` and `easy` push the next review further out (simplified SM-2).',
  security,
  request: { params: idParam, ...jsonBody(reviewRequestSchema) },
  responses: {
    200: json(reviewResultSchema, 'When the highlight comes up next.'),
    400: jsonError('Invalid grade (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such highlight (NOT_FOUND).'),
  },
});

export function toApiHighlight(row: HighlightRow): Highlight {
  return {
    id: row.id,
    bookmarkId: row.bookmarkId,
    text: row.text,
    prefix: row.prefix,
    suffix: row.suffix,
    position: row.position,
    color: row.color,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Escapes LIKE wildcards (used with ESCAPE '\'). */
const likeEscape = (value: string) => value.replace(/[\\%_]/g, '\\$&');

export function highlightRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  const ownBookmark = (c: Parameters<typeof requireUser>[0], userId: string, id: string) => {
    const row = c.var.deps.db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, userId)))
      .get();
    if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
    return row;
  };
  const ownHighlight = (c: Parameters<typeof requireUser>[0], userId: string, id: string) => {
    const row = c.var.deps.db
      .select()
      .from(highlights)
      .where(and(eq(highlights.id, id), eq(highlights.userId, userId)))
      .get();
    if (!row) throw new AppError('NOT_FOUND', 'Highlight not found');
    return row;
  };

  router.openapi(listRoute, (c) => {
    const user = requireUser(c);
    const bookmark = ownBookmark(c, user.id, c.req.valid('param').id);
    const rows = c.var.deps.db
      .select()
      .from(highlights)
      .where(eq(highlights.bookmarkId, bookmark.id))
      .orderBy(asc(highlights.position), asc(highlights.id))
      .all();
    return c.json({ items: rows.map(toApiHighlight) }, 200);
  });

  router.openapi(createRouteDef, (c) => {
    const user = requireUser(c);
    const bookmark = ownBookmark(c, user.id, c.req.valid('param').id);
    const input = c.req.valid('json');
    const { db } = c.var.deps;
    return db.transaction((tx) => {
      // The same passage selected again (same quote, context and offset): no twin highlight.
      const same = tx
        .select({ id: highlights.id })
        .from(highlights)
        .where(
          and(
            eq(highlights.bookmarkId, bookmark.id),
            eq(highlights.text, input.text),
            eq(highlights.prefix, input.prefix),
            eq(highlights.suffix, input.suffix),
            eq(highlights.position, input.position),
          ),
        )
        .get();
      if (same) {
        const row = tx
          .update(highlights)
          .set({
            color: input.color,
            ...(input.note ? { note: input.note } : {}),
            updatedAt: new Date(),
          })
          .where(eq(highlights.id, same.id))
          .returning()
          .get();
        return c.json(toApiHighlight(row), 200);
      }
      const row = tx
        .insert(highlights)
        .values({ ...input, userId: user.id, bookmarkId: bookmark.id })
        .returning()
        .get();
      return c.json(toApiHighlight(row), 201);
    });
  });

  router.openapi(updateRoute, (c) => {
    const user = requireUser(c);
    const existing = ownHighlight(c, user.id, c.req.valid('param').id);
    const row = c.var.deps.db
      .update(highlights)
      .set({ ...c.req.valid('json'), updatedAt: new Date() })
      .where(eq(highlights.id, existing.id))
      .returning()
      .get();
    return c.json(toApiHighlight(row), 200);
  });

  router.openapi(deleteRoute, (c) => {
    const user = requireUser(c);
    const existing = ownHighlight(c, user.id, c.req.valid('param').id);
    c.var.deps.db.delete(highlights).where(eq(highlights.id, existing.id)).run();
    return c.body(null, 204);
  });

  router.openapi(allRoute, (c) => {
    const user = requireUser(c);
    const { q, color, cursor, limit } = c.req.valid('query');
    const words = (q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    const rows = c.var.deps.db
      .select({
        highlight: highlights,
        bookmark: { id: bookmarks.id, title: bookmarks.title, url: bookmarks.url },
      })
      .from(highlights)
      .innerJoin(bookmarks, eq(bookmarks.id, highlights.bookmarkId))
      .where(
        and(
          eq(highlights.userId, user.id),
          sql`${bookmarks.status} <> 'trashed'`,
          color ? eq(highlights.color, color) : undefined,
          cursor ? lt(highlights.id, cursor) : undefined,
          ...words.map(
            (word) =>
              sql`(lower(${highlights.text}) LIKE ${`%${likeEscape(word)}%`} ESCAPE '\\' OR lower(${highlights.note}) LIKE ${`%${likeEscape(word)}%`} ESCAPE '\\')`,
          ),
        ),
      )
      .orderBy(desc(highlights.id))
      .limit(limit + 1)
      .all();
    const page = rows.slice(0, limit);
    return c.json(
      {
        items: page.map((row) => ({
          ...toApiHighlight(row.highlight),
          bookmark: { ...row.bookmark, title: row.bookmark.title || row.bookmark.url },
        })),
        nextCursor: rows.length > limit ? (page.at(-1)?.highlight.id ?? null) : null,
      },
      200,
    );
  });

  router.openapi(reviewQueueRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const now = new Date();
    const due = and(
      eq(highlights.userId, user.id),
      sql`${bookmarks.status} <> 'trashed'`,
      or(isNull(highlights.reviewDueAt), lte(highlights.reviewDueAt, now)),
    );
    const rows = db
      .select({
        highlight: highlights,
        bookmark: { id: bookmarks.id, title: bookmarks.title, url: bookmarks.url },
      })
      .from(highlights)
      .innerJoin(bookmarks, eq(bookmarks.id, highlights.bookmarkId))
      .where(due)
      .orderBy(
        sql`coalesce(${highlights.reviewDueAt}, ${highlights.createdAt})`,
        asc(highlights.id),
      )
      .limit(REVIEW_SESSION_MAX)
      .all();
    const dueCount =
      db
        .select({ n: sql<number>`count(*)` })
        .from(highlights)
        .innerJoin(bookmarks, eq(bookmarks.id, highlights.bookmarkId))
        .where(due)
        .get()?.n ?? 0;
    return c.json(
      {
        items: rows.map((row) => ({
          ...toApiHighlight(row.highlight),
          bookmark: { ...row.bookmark, title: row.bookmark.title || row.bookmark.url },
        })),
        dueCount,
      },
      200,
    );
  });

  router.openapi(reviewRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const row = db
      .select()
      .from(highlights)
      .where(and(eq(highlights.id, c.req.valid('param').id), eq(highlights.userId, user.id)))
      .get();
    if (!row) throw new AppError('NOT_FOUND', 'Highlight not found');
    const next = nextReview(
      { intervalDays: row.reviewIntervalDays, ease: row.reviewEase, reps: row.reviewReps },
      c.req.valid('json').grade,
      new Date(),
    );
    db.update(highlights)
      .set({
        reviewDueAt: next.dueAt,
        reviewIntervalDays: next.intervalDays,
        reviewEase: next.ease,
        reviewReps: next.reps,
        // Reviewing is no edit of the highlight.
        updatedAt: row.updatedAt,
      })
      .where(eq(highlights.id, row.id))
      .run();
    return c.json({ dueAt: next.dueAt.toISOString(), intervalDays: next.intervalDays }, 200);
  });

  return router;
}
