import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { changeLog, eq, max } from '@hort/db';
import {
  syncChangesQuerySchema,
  syncChangesResponseSchema,
  syncCursorResponseSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { readChanges } from '../sync/feed.js';
import { json, jsonError, security } from './openapi.js';

const changesRoute = createRoute({
  method: 'get',
  path: '/sync/changes',
  tags: ['Sync'],
  summary: 'What changed since the last sync',
  description:
    'The change feed for clients that keep their own copy (ADR 0086): bookmarks, tags, collections and cockpit parts that changed after `since`, each once with its current state; `data` is null for deleted ones. Start with `since=0` (everything), then pass the returned `cursor`; ask again while `hasMore` is true. Deletions are remembered for 90 days: a client further behind gets 410 and starts again from 0. Bookmarks in collections other people shared with you are not included.',
  security,
  request: { query: syncChangesQuerySchema },
  responses: {
    200: json(syncChangesResponseSchema, 'Changes in feed order.'),
    400: jsonError('Invalid query (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    410: jsonError('`since` is older than the feed reaches back (SYNC_RESYNC_REQUIRED).'),
  },
});

const cursorRoute = createRoute({
  method: 'get',
  path: '/sync/cursor',
  tags: ['Sync'],
  summary: 'The current end of the change feed',
  description:
    'For a client that just loaded everything the regular way: pass the returned `cursor` as `since` next time to get only what changes from now on.',
  security,
  responses: {
    200: json(syncCursorResponseSchema, 'The newest feed position (0 when empty).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function syncRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(changesRoute, (c) => {
    const user = requireUser(c);
    const { since, limit } = c.req.valid('query');
    return c.json(readChanges(c.var.deps.db, user.id, since, limit), 200);
  });
  router.openapi(cursorRoute, (c) => {
    const user = requireUser(c);
    const row = c.var.deps.db
      .select({ cursor: max(changeLog.seq) })
      .from(changeLog)
      .where(eq(changeLog.userId, user.id))
      .get();
    return c.json({ cursor: row?.cursor ?? 0 }, 200);
  });
  return router;
}
