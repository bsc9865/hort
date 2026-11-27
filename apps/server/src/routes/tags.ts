import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { and, bookmarks, bookmarkTags, eq, ne, sql, tags } from '@hort/db';
import {
  createTagRequestSchema,
  mergeTagsRequestSchema,
  tagKey,
  tagListQuerySchema,
  tagListResponseSchema,
  tagOperationResponseSchema,
  tagSchema,
  tagUndoResponseSchema,
  updateTagRequestSchema,
} from '@hort/shared';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import {
  createTag,
  deleteTag,
  mergeTags,
  toApiTag,
  undoTagOperation,
  updateTag,
} from '../tags/manage.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const idParam = z.object({ id: z.string() });

const createTagRoute = createRoute({
  method: 'post',
  path: '/tags',
  tags: ['Tags'],
  summary: 'Create a tag',
  description: 'Creates a tag without bookmarks, e.g. as a parent for other tags.',
  security,
  request: jsonBody(createTagRequestSchema),
  responses: {
    201: json(tagSchema, 'The new tag.'),
    400: jsonError('Invalid name, color or parent (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('Parent tag not found (NOT_FOUND).'),
    409: jsonError('A tag with this name exists (CONFLICT).'),
  },
});

const updateTagRoute = createRoute({
  method: 'patch',
  path: '/tags/{id}',
  tags: ['Tags'],
  summary: 'Rename, move or color a tag',
  description:
    'Renaming applies to every bookmark with the tag. A name that another tag already has (case-insensitive) fails with CONFLICT – merge the tags instead. `parentId` moves the tag in the tree; it cannot be placed inside itself.',
  security,
  request: { params: idParam, ...jsonBody(updateTagRequestSchema) },
  responses: {
    200: json(tagSchema, 'The changed tag.'),
    400: jsonError('Invalid value or the tree would loop (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('Tag or parent not found (NOT_FOUND).'),
    409: jsonError('A tag with this name exists (CONFLICT).'),
  },
});

const deleteTagRoute = createRoute({
  method: 'delete',
  path: '/tags/{id}',
  tags: ['Tags'],
  summary: 'Delete a tag',
  description:
    'Removes the tag from all bookmarks (the bookmarks stay) and moves its child tags up one level. Can be undone for 30 days.',
  security,
  request: { params: idParam },
  responses: {
    200: json(tagOperationResponseSchema, 'What changed, with the undo handle.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('Tag not found (NOT_FOUND).'),
  },
});

const mergeTagsRoute = createRoute({
  method: 'post',
  path: '/tags/merge',
  tags: ['Tags'],
  summary: 'Merge tags',
  description:
    'Gives every bookmark of the source tags the target tag, moves their child tags under the target and deletes the sources – in one transaction. Can be undone for 30 days.',
  security,
  request: jsonBody(mergeTagsRequestSchema),
  responses: {
    200: json(tagOperationResponseSchema, 'What changed, with the undo handle.'),
    400: jsonError('No source other than the target (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('A tag was not found (NOT_FOUND).'),
  },
});

const undoTagRoute = createRoute({
  method: 'post',
  path: '/tags/operations/{id}/undo',
  tags: ['Tags'],
  summary: 'Undo a tag merge or delete',
  description:
    'Restores the deleted tags with their bookmarks and child tags. Fails with CONFLICT when a tag with one of the names was created since.',
  security,
  request: { params: idParam },
  responses: {
    200: json(tagUndoResponseSchema, 'Number of restored tags.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('Operation not found or expired (NOT_FOUND).'),
    409: jsonError('Already undone, or a tag name is taken again (CONFLICT).'),
  },
});

const listTagsRoute = createRoute({
  method: 'get',
  path: '/tags',
  tags: ['Tags'],
  summary: 'List or suggest tags',
  description:
    'Without `q`: the most used tags. With `q`: tags whose name or one of its words starts with `q` (case-insensitive), exact and prefix matches first, then by use. Counts exclude the trash.',
  security,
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
        parentId: tags.parentId,
        color: tags.color,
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
    const ranked: { tag: ReturnType<typeof toApiTag>; rank: number }[] = [];
    for (const row of rows) {
      const rank = query === '' ? 0 : matchRank(row.name, query);
      if (rank !== null) ranked.push({ tag: toApiTag(row, row.count), rank });
    }
    ranked.sort(
      (a, b) =>
        a.rank - b.rank || b.tag.count - a.tag.count || a.tag.name.localeCompare(b.tag.name),
    );
    return c.json({ items: ranked.slice(0, limit).map((entry) => entry.tag) }, 200);
  });
  router.openapi(createTagRoute, (c) => {
    const user = requireUser(c);
    return c.json(createTag(c.var.deps.db, user.id, c.req.valid('json')), 201);
  });
  router.openapi(mergeTagsRoute, (c) => {
    const user = requireUser(c);
    return c.json(mergeTags(c.var.deps.db, user.id, c.req.valid('json')), 200);
  });
  router.openapi(undoTagRoute, (c) => {
    const user = requireUser(c);
    return c.json(undoTagOperation(c.var.deps.db, user.id, c.req.valid('param').id), 200);
  });
  router.openapi(updateTagRoute, (c) => {
    const user = requireUser(c);
    return c.json(
      updateTag(c.var.deps.db, user.id, c.req.valid('param').id, c.req.valid('json')),
      200,
    );
  });
  router.openapi(deleteTagRoute, (c) => {
    const user = requireUser(c);
    return c.json(deleteTag(c.var.deps.db, user.id, c.req.valid('param').id), 200);
  });
  return router;
}
