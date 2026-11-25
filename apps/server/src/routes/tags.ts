import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { and, bookmarks, bookmarkTags, eq, ne, sql, tags } from '@hort/db';
import { tagKey, tagListQuerySchema, tagListResponseSchema, type Tag } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { json, jsonError } from './openapi.js';

const listTagsRoute = createRoute({
  method: 'get',
  path: '/tags',
  tags: ['Tags'],
  summary: 'List or suggest tags',
  description:
    'Without `q`: the most used tags. With `q`: tags whose name or one of its words starts with `q` (case-insensitive), exact and prefix matches first, then by use. Counts exclude the trash.',
  security: [{ session: [] }],
  request: { query: tagListQuerySchema },
  responses: {
    200: json(tagListResponseSchema, 'Tags with usage counts.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

/** 0 = exact, 1 = name starts with q, 2 = a later word starts with q, null = no match. */
function matchRank(name: string, query: string): number | null {
  const key = tagKey(name);
  if (key === query) return 0;
  if (key.startsWith(query)) return 1;
  return key.split(/[\s\-_/.]+/).some((word) => word.startsWith(query)) ? 2 : null;
}

export function tagRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(listTagsRoute, (c) => {
    const user = requireUser(c);
    const { q, limit } = c.req.valid('query');
    // A user has hundreds of tags at most: matching in JS keeps it Unicode-aware.
    const rows = c.var.deps.db
      .select({
        id: tags.id,
        name: tags.name,
        count: sql<number>`count(${bookmarks.id})`,
      })
      .from(tags)
      .leftJoin(bookmarkTags, eq(bookmarkTags.tagId, tags.id))
      .leftJoin(
        bookmarks,
        and(eq(bookmarks.id, bookmarkTags.bookmarkId), ne(bookmarks.status, 'trashed')),
      )
      .where(eq(tags.userId, user.id))
      .groupBy(tags.id)
      .all();

    const query = tagKey(q ?? '');
    const ranked: { tag: Tag; rank: number }[] = [];
    for (const tag of rows) {
      const rank = query === '' ? 0 : matchRank(tag.name, query);
      if (rank !== null) ranked.push({ tag, rank });
    }
    ranked.sort(
      (a, b) =>
        a.rank - b.rank || b.tag.count - a.tag.count || a.tag.name.localeCompare(b.tag.name),
    );
    return c.json({ items: ranked.slice(0, limit).map((entry) => entry.tag) }, 200);
  });
  return router;
}
