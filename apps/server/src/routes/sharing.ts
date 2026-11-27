import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  addMemberRequestSchema,
  bookmarkSchema,
  collectionMemberListSchema,
  collectionMemberSchema,
  createSharedBookmarkRequestSchema,
  sharedBookmarkListSchema,
  sharedBookmarksQuerySchema,
  sharedCollectionListSchema,
  updateMemberRequestSchema,
  updateSharedBookmarkRequestSchema,
} from '@hort/shared';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import {
  addMember,
  createSharedBookmark,
  listMembers,
  removeMember,
  removeSharedBookmark,
  sharedBookmarks,
  sharedWithMe,
  updateMember,
  updateSharedBookmark,
} from '../collections/sharing.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const tags = ['Sharing'];
const idParam = z.object({ id: z.string() });
const memberParam = z.object({ id: z.string(), userId: z.string() });
const bookmarkParam = z.object({ id: z.string(), bookmarkId: z.string() });
const errors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Your role in this collection is not enough (FORBIDDEN).'),
  404: jsonError('Collection, member or bookmark not found or not shared with you (NOT_FOUND).'),
};

const listMembersRoute = createRoute({
  method: 'get',
  path: '/collections/{id}/members',
  tags,
  summary: 'People a collection is shared with',
  description:
    'For the owner and members with the admin role. Roles: viewer (read), editor (also add, change, remove bookmarks), admin (also manage members). Sharing includes sub-collections.',
  security,
  request: { params: idParam },
  responses: { 200: json(collectionMemberListSchema, 'The members.'), ...errors },
});

const addMemberRoute = createRoute({
  method: 'post',
  path: '/collections/{id}/members',
  tags,
  summary: 'Share a collection with an account',
  description: 'The person needs an account on this instance (invite them first).',
  security,
  request: { params: idParam, ...jsonBody(addMemberRequestSchema) },
  responses: {
    201: json(collectionMemberSchema, 'The new member.'),
    409: jsonError('Already a member, or the owner (CONFLICT).'),
    ...errors,
  },
});

const updateMemberRoute = createRoute({
  method: 'patch',
  path: '/collections/{id}/members/{userId}',
  tags,
  summary: "Change a member's role",
  security,
  request: { params: memberParam, ...jsonBody(updateMemberRequestSchema) },
  responses: { 200: json(collectionMemberSchema, 'The member.'), ...errors },
});

const removeMemberRoute = createRoute({
  method: 'delete',
  path: '/collections/{id}/members/{userId}',
  tags,
  summary: 'Stop sharing with a member (or leave yourself)',
  security,
  request: { params: memberParam },
  responses: { 204: { description: 'Removed.' }, ...errors },
});

const sharedRoute = createRoute({
  method: 'get',
  path: '/shared',
  tags,
  summary: 'Collections shared with you',
  description:
    'Their bookmarks belong to the owner: they are not part of your library, search or export.',
  security,
  responses: { 200: json(sharedCollectionListSchema, 'Shared collections.'), ...errors },
});

const sharedBookmarksRoute = createRoute({
  method: 'get',
  path: '/shared/{id}/bookmarks',
  tags,
  summary: 'Bookmarks of a shared collection',
  description: 'Includes sub-collections; newest first; `q` filters by words.',
  security,
  request: { params: idParam, query: sharedBookmarksQuerySchema },
  responses: { 200: json(sharedBookmarkListSchema, 'One page.'), ...errors },
});

const createSharedRoute = createRoute({
  method: 'post',
  path: '/shared/{id}/bookmarks',
  tags,
  summary: 'Add a bookmark to a shared collection',
  description: "Editors and admins. The bookmark belongs to the collection's owner.",
  security,
  request: { params: idParam, ...jsonBody(createSharedBookmarkRequestSchema) },
  responses: { 201: json(bookmarkSchema, 'The new bookmark.'), ...errors },
});

const updateSharedRoute = createRoute({
  method: 'patch',
  path: '/shared/{id}/bookmarks/{bookmarkId}',
  tags,
  summary: 'Change a bookmark in a shared collection',
  security,
  request: { params: bookmarkParam, ...jsonBody(updateSharedBookmarkRequestSchema) },
  responses: { 200: json(bookmarkSchema, 'The changed bookmark.'), ...errors },
});

const removeSharedRoute = createRoute({
  method: 'delete',
  path: '/shared/{id}/bookmarks/{bookmarkId}',
  tags,
  summary: 'Remove a bookmark from a shared collection',
  description:
    "Takes it out of the collection; if it is in no other collection of the owner, it goes to the owner's trash.",
  security,
  request: { params: bookmarkParam },
  responses: {
    200: json(z.object({ trashed: z.boolean() }), 'Whether it went to the trash.'),
    ...errors,
  },
});

const leaveRoute = createRoute({
  method: 'delete',
  path: '/shared/{id}/membership',
  tags,
  summary: 'Leave a shared collection',
  security,
  request: { params: idParam },
  responses: { 204: { description: 'Left.' }, ...errors },
});

export function sharingRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(listMembersRoute, (c) =>
    c.json({ items: listMembers(c.var.deps.db, requireUser(c).id, c.req.valid('param').id) }, 200),
  );
  router.openapi(addMemberRoute, (c) =>
    c.json(
      addMember(c.var.deps.db, requireUser(c), c.req.valid('param').id, c.req.valid('json')),
      201,
    ),
  );
  router.openapi(updateMemberRoute, (c) => {
    const { id, userId } = c.req.valid('param');
    return c.json(
      updateMember(c.var.deps.db, requireUser(c).id, id, userId, c.req.valid('json').role),
      200,
    );
  });
  router.openapi(removeMemberRoute, (c) => {
    const { id, userId } = c.req.valid('param');
    removeMember(c.var.deps.db, requireUser(c).id, id, userId);
    return c.body(null, 204);
  });
  router.openapi(sharedRoute, (c) =>
    c.json({ items: sharedWithMe(c.var.deps.db, requireUser(c).id) }, 200),
  );
  router.openapi(sharedBookmarksRoute, (c) =>
    c.json(
      sharedBookmarks(
        c.var.deps.db,
        requireUser(c).id,
        c.req.valid('param').id,
        c.req.valid('query'),
      ),
      200,
    ),
  );
  router.openapi(createSharedRoute, (c) => {
    const { db, services } = c.var.deps;
    const created = createSharedBookmark(
      db,
      requireUser(c).id,
      c.req.valid('param').id,
      c.req.valid('json'),
      {
        archive: services.archive.available,
      },
    );
    services.worker.notify();
    return c.json(created, 201);
  });
  router.openapi(updateSharedRoute, (c) => {
    const { id, bookmarkId } = c.req.valid('param');
    const updated = updateSharedBookmark(
      c.var.deps.db,
      requireUser(c).id,
      id,
      bookmarkId,
      c.req.valid('json'),
    );
    c.var.deps.services.worker.notify();
    return c.json(updated, 200);
  });
  router.openapi(removeSharedRoute, (c) => {
    const { id, bookmarkId } = c.req.valid('param');
    const result = removeSharedBookmark(c.var.deps.db, requireUser(c).id, id, bookmarkId);
    c.var.deps.services.worker.notify();
    return c.json(result, 200);
  });
  router.openapi(leaveRoute, (c) => {
    const user = requireUser(c);
    removeMember(c.var.deps.db, user.id, c.req.valid('param').id, user.id);
    return c.body(null, 204);
  });
  return router;
}
