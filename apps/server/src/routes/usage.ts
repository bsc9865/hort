import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { and, bookmarks, eq } from '@hort/db';
import {
  cleanupSuggestionsSchema,
  dismissUsageSuggestionSchema,
  rediscoverQuerySchema,
  rediscoverSchema,
  usageSuggestionsSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { cleanupSuggestions } from '../usage/cleanup.js';
import { rediscover } from '../usage/rediscover.js';
import { dismissUsageSuggestion, usageSuggestions } from '../usage/suggestions.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const listRoute = createRoute({
  method: 'get',
  path: '/suggestions/usage',
  tags: ['Bookmarks'],
  summary: 'Tidy-up suggestions from usage',
  description:
    'Often opened bookmarks that are not in the cockpit, and bookmarks not opened for `catalogSuggestMonths` months (setting; 0 = off) that could move to the catalog. Unused time counts from the latest of opening, editing, saving and the start of usage tracking on this server. Pinned and cockpit bookmarks are never suggested for the catalog. Nothing is changed: use the cockpit, PATCH or bulk endpoints to act (ADR 0050).',
  security,
  responses: {
    200: json(usageSuggestionsSchema, 'The suggestions.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const dismissRoute = createRoute({
  method: 'post',
  path: '/suggestions/usage/dismiss',
  tags: ['Bookmarks'],
  summary: 'Do not suggest this again',
  description: 'The bookmark is not suggested again for this kind (cockpit or catalog).',
  security,
  request: jsonBody(dismissUsageSuggestionSchema),
  responses: {
    204: { description: 'Dismissed.' },
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const rediscoverRoute = createRoute({
  method: 'get',
  path: '/rediscover',
  tags: ['Bookmarks'],
  summary: 'Reminders, on this day, random picks',
  description:
    'Due and upcoming reminders (set `remindAt` on a bookmark), bookmarks saved on this calendar day in earlier years (pass `utcOffset` for your time zone), three random bookmarks (call again for others) and how many bookmarks you saved and opened in the last 7 days (ADR 0051).',
  security,
  request: { query: rediscoverQuerySchema },
  responses: {
    200: json(rediscoverSchema, 'What to look at again.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const cleanupRoute = createRoute({
  method: 'get',
  path: '/suggestions/cleanup',
  tags: ['Bookmarks'],
  summary: 'Cleanup assistant: tags, collections, duplicates',
  description:
    'Proposals to review (ADR 0056): tags that look alike (case, accents, separators, plural "s") with the most used one as merge target, tags on no bookmark, empty collections, and how many duplicate groups exist. Apply them with the tag merge and tag delete endpoints (both undoable), collection delete and the duplicates page.',
  security,
  responses: {
    200: json(cleanupSuggestionsSchema, 'The proposals.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function usageRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(listRoute, (c) => {
    const user = requireUser(c);
    return c.json(usageSuggestions(c.var.deps.db, user), 200);
  });

  router.openapi(dismissRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { bookmarkId, kind } = c.req.valid('json');
    const own = db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(and(eq(bookmarks.id, bookmarkId), eq(bookmarks.userId, user.id)))
      .get();
    if (!own) throw new AppError('NOT_FOUND', 'Bookmark not found');
    dismissUsageSuggestion(db, bookmarkId, kind);
    return c.body(null, 204);
  });

  router.openapi(cleanupRoute, (c) => {
    const user = requireUser(c);
    return c.json(cleanupSuggestions(c.var.deps.db, user.id), 200);
  });

  router.openapi(rediscoverRoute, (c) => {
    const user = requireUser(c);
    const { utcOffset, round } = c.req.valid('query');
    return c.json(rediscover(c.var.deps.db, user.id, utcOffset, Date.now(), round), 200);
  });

  return router;
}
