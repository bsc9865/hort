import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { randomBytes } from 'node:crypto';
import { toRss } from '@hort/exporters';
import {
  and,
  bookmarkCollections,
  bookmarks,
  collections,
  desc,
  eq,
  feeds,
  inArray,
  ne,
  type Db,
} from '@hort/db';
import { parseQuery } from '@hort/search';
import { FEED_ITEMS_MAX, feedInfoSchema, type FeedInfo } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { enforceLimit, RateLimiter } from '../auth/rate-limit.js';
import { clientIp, expectedOrigin } from '../auth/request-info.js';
import { requireUser } from '../auth/require-user.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { loadRelations } from '../bookmarks/relations.js';
import { AppError } from '../errors.js';
import { matchingBookmarkIds } from '../search/execute.js';
import { loadSharingSettings } from '../sharing/settings.js';
import { json, jsonError, security } from './openapi.js';

const MINUTE = 60 * 1000;

const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});
const tokenParam = z.object({
  token: z
    .string()
    .regex(/^[\w-]{20,64}$/)
    .openapi({ param: { name: 'token', in: 'path' } }),
});
const ownerErrors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  404: jsonError('No such collection of yours (NOT_FOUND).'),
};

const getRoute = createRoute({
  method: 'get',
  path: '/collections/{id}/feed',
  tags: ['Collections'],
  summary: 'The RSS feed of a collection or smart list',
  description: '`url` is null while the feed is off (ADR 0057).',
  security,
  request: { params: idParam },
  responses: { 200: json(feedInfoSchema, 'Feed address and last fetch.'), ...ownerErrors },
});

const enableRoute = createRoute({
  method: 'put',
  path: '/collections/{id}/feed',
  tags: ['Collections'],
  summary: 'Turn the feed on, or get a new address',
  description:
    'Creates a secret feed address for feed readers (no sign-in needed to read it). Calling it again replaces the address: the old one stops working. The feed lists the 50 newest bookmarks (with sub-collections; for smart lists the search results) with title, link and description – no notes.',
  security,
  request: { params: idParam },
  responses: { 200: json(feedInfoSchema, 'The new address.'), ...ownerErrors },
});

const disableRoute = createRoute({
  method: 'delete',
  path: '/collections/{id}/feed',
  tags: ['Collections'],
  summary: 'Turn the feed off',
  security,
  request: { params: idParam },
  responses: { 204: { description: 'The address no longer works.' }, ...ownerErrors },
});

const publicRoute = createRoute({
  method: 'get',
  path: '/public/feeds/{token}',
  tags: ['Collections'],
  summary: 'Read a feed (RSS 2.0)',
  description: 'For feed readers: the secret address is the only credential.',
  request: { params: tokenParam },
  responses: {
    200: {
      description: 'RSS 2.0 document.',
      content: { 'application/rss+xml': { schema: z.string() } },
    },
    404: jsonError('Unknown or revoked feed (NOT_FOUND).'),
    429: jsonError('Too many requests (RATE_LIMITED).'),
  },
});

function ownCollection(db: Db, userId: string, id: string) {
  const row = db
    .select()
    .from(collections)
    .where(and(eq(collections.id, id), eq(collections.userId, userId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Collection not found');
  return row;
}

function info(origin: string, row: { token: string; lastFetchedAt: Date | null } | undefined) {
  return {
    url: row ? `${origin}/api/public/feeds/${row.token}` : null,
    lastFetchedAt: row?.lastFetchedAt?.toISOString() ?? null,
  } satisfies FeedInfo;
}

/** The newest bookmarks of a collection (with sub-collections) or of a smart list's search. */
function feedBookmarkIds(db: Db, userId: string, collectionId: string, smartQuery: string | null) {
  if (smartQuery !== null) {
    return matchingBookmarkIds(db, userId, parseQuery(smartQuery)).slice(0, FEED_ITEMS_MAX);
  }
  const scope = loadCollectionTree(db, userId).descendants(collectionId);
  return db
    .selectDistinct({ id: bookmarks.id, createdAt: bookmarks.createdAt })
    .from(bookmarks)
    .innerJoin(bookmarkCollections, eq(bookmarkCollections.bookmarkId, bookmarks.id))
    .where(
      and(
        eq(bookmarks.userId, userId),
        ne(bookmarks.status, 'trashed'),
        inArray(bookmarkCollections.collectionId, scope),
      ),
    )
    .orderBy(desc(bookmarks.createdAt))
    .limit(FEED_ITEMS_MAX)
    .all()
    .map((row) => row.id);
}

export function feedRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  const readLimiter = new RateLimiter(60, MINUTE);

  router.openapi(getRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const collection = ownCollection(db, user.id, c.req.valid('param').id);
    const row = db.select().from(feeds).where(eq(feeds.collectionId, collection.id)).get();
    return c.json(info(expectedOrigin(c), row), 200);
  });

  router.openapi(enableRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    if (!loadSharingSettings(db).publicFeeds) {
      throw new AppError('SHARING_DISABLED', 'Feeds are turned off on this instance');
    }
    const collection = ownCollection(db, user.id, c.req.valid('param').id);
    const token = randomBytes(24).toString('base64url');
    const row = db
      .insert(feeds)
      .values({ userId: user.id, collectionId: collection.id, token })
      .onConflictDoUpdate({ target: feeds.collectionId, set: { token, lastFetchedAt: null } })
      .returning()
      .get();
    return c.json(info(expectedOrigin(c), row), 200);
  });

  router.openapi(disableRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const collection = ownCollection(db, user.id, c.req.valid('param').id);
    db.delete(feeds).where(eq(feeds.collectionId, collection.id)).run();
    return c.body(null, 204);
  });

  router.openapi(publicRoute, (c) => {
    enforceLimit(c, readLimiter, clientIp(c));
    const { db } = c.var.deps;
    const feed = db
      .select()
      .from(feeds)
      .where(eq(feeds.token, c.req.valid('param').token))
      .get();
    const collection = feed
      ? db.select().from(collections).where(eq(collections.id, feed.collectionId)).get()
      : undefined;
    if (!feed || !collection || !loadSharingSettings(db).publicFeeds) {
      throw new AppError('NOT_FOUND', 'Feed not found');
    }
    db.update(feeds).set({ lastFetchedAt: new Date() }).where(eq(feeds.id, feed.id)).run();

    const ids = feedBookmarkIds(db, feed.userId, collection.id, collection.smartQuery);
    const rows = new Map(
      (ids.length > 0
        ? db.select().from(bookmarks).where(inArray(bookmarks.id, ids)).all()
        : []
      ).map((row) => [row.id, row]),
    );
    const relations = loadRelations(db, feed.userId, ids);
    const origin = expectedOrigin(c);
    const xml = toRss({
      title: collection.name,
      link: `${origin}/library?collection=${collection.id}`,
      description: collection.smartQuery ?? collection.name,
      self: `${origin}/api/public/feeds/${feed.token}`,
      items: ids.flatMap((id) => {
        const row = rows.get(id);
        if (!row) return [];
        return [
          {
            title: row.title,
            link: row.url,
            guid: row.id,
            pubDate: row.createdAt,
            ...(row.description ? { description: row.description } : {}),
            categories: relations.get(id)?.tags ?? [],
          },
        ];
      }),
    });
    return c.body(xml, 200, {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
    });
  });

  return router;
}
