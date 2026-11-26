import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, bookmarks, eq, ne, users } from '@hort/db';
import { enqueueJob } from '@hort/jobs';
import {
  bookmarkSchema,
  linkCheckSummarySchema,
  parseUserSettings,
  runLinkChecksResponseSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { requireUser } from '../auth/require-user.js';
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';
import { AppError } from '../errors.js';
import { LINK_CHECK_BATCH } from '../link-check/job.js';
import { checkBookmark, scheduleAll, summarize } from '../link-check/service.js';
import { json, jsonError, security } from './openapi.js';

const checkRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/check',
  tags: ['Link checks'],
  summary: 'Check a link now',
  description:
    'Requests the page (headers only, SSRF-protected) and stores the result in `linkCheck`. Takes up to about 30 seconds for unresponsive sites.',
  security,
  request: {
    params: z.object({
      id: z
        .string()
        .min(1)
        .openapi({ param: { name: 'id', in: 'path' } }),
    }),
  },
  responses: {
    200: json(bookmarkSchema, 'The bookmark with its new `linkCheck`.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark, or it is in the trash (NOT_FOUND).'),
    409: jsonError('Link checks are turned off on this server (LINK_CHECK_DISABLED).'),
    429: jsonError('Too many checks (RATE_LIMITED).'),
  },
});

const runRoute = createRoute({
  method: 'post',
  path: '/link-checks/run',
  tags: ['Link checks'],
  summary: 'Check all links soon',
  description:
    'Makes every bookmark due and starts the background checker. Large libraries take a while: requests to one site are spaced out.',
  security,
  responses: {
    202: json(runLinkChecksResponseSchema, 'Number of bookmarks scheduled.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    409: jsonError('Link checks are turned off (LINK_CHECK_DISABLED).'),
  },
});

const summaryRoute = createRoute({
  method: 'get',
  path: '/link-checks/summary',
  tags: ['Link checks'],
  summary: 'Link check counts',
  description:
    'How many of your bookmarks are ok, redirected, broken, failing once, not checkable or not checked yet. List them with the search operators `is:broken` and `is:redirect`.',
  security,
  responses: {
    200: json(linkCheckSummarySchema, 'Counts and the time of the latest check.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function linkCheckRoutes() {
  const checkLimiter = new RateLimiter(30, 60 * 1000);
  const router = new OpenAPIHono<AppEnv>();
  const userEnabled = (c: Parameters<typeof requireUser>[0], userId: string) =>
    parseUserSettings(
      c.var.deps.db
        .select({ settings: users.settings })
        .from(users)
        .where(eq(users.id, userId))
        .get()?.settings,
    ).linkCheckEnabled;

  router.openapi(checkRoute, async (c) => {
    const user = requireUser(c);
    const { db, config, services } = c.var.deps;
    if (!config.linkCheck) throw new AppError('LINK_CHECK_DISABLED');
    enforceLimit(c, checkLimiter, user.id);
    const row = db
      .select()
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.id, c.req.valid('param').id),
          eq(bookmarks.userId, user.id),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .get();
    if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
    await checkBookmark(db, services.linkChecker, row, c.req.raw.signal);
    return c.json(toApiBookmark(row, loadRelations(db, user.id, [row.id]).get(row.id)), 200);
  });

  router.openapi(runRoute, (c) => {
    const user = requireUser(c);
    const { db, config, services } = c.var.deps;
    if (!config.linkCheck || !userEnabled(c, user.id)) throw new AppError('LINK_CHECK_DISABLED');
    const scheduled = scheduleAll(db, user.id);
    enqueueJob(
      db,
      LINK_CHECK_BATCH,
      {},
      { dedupeKey: LINK_CHECK_BATCH, maxAttempts: 1, priority: -1 },
    );
    services.worker.notify();
    return c.json({ scheduled }, 202);
  });

  router.openapi(summaryRoute, (c) => {
    const user = requireUser(c);
    const { db, config } = c.var.deps;
    return c.json(
      {
        available: config.linkCheck,
        enabled: userEnabled(c, user.id),
        ...summarize(db, user.id),
      },
      200,
    );
  });
  return router;
}
