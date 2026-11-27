import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  adminUserListSchema,
  adminUserSchema,
  createdLinkSchema,
  createInviteRequestSchema,
  inviteListSchema,
  registrationSettingsSchema,
  updateAdminUserRequestSchema,
} from '@hort/shared';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import {
  createInvite,
  createResetLink,
  deleteInvite,
  deleteUser,
  listInvites,
  listUsers,
  setUserRole,
} from '../admin/users.js';
import { isRegistrationOpen, setRegistrationOpen } from '../auth/instance.js';
import { requireAdminSession } from '../auth/require-admin.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const idParam = z.object({ id: z.string() });
const errors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Only administrators, only with a browser session (FORBIDDEN).'),
};
const tags = ['Administration'];

const listUsersRoute = createRoute({
  method: 'get',
  path: '/admin/users',
  tags,
  summary: 'List the accounts of this instance',
  security,
  responses: { 200: json(adminUserListSchema, 'All accounts, oldest first.'), ...errors },
});

const updateUserRoute = createRoute({
  method: 'patch',
  path: '/admin/users/{id}',
  tags,
  summary: "Change an account's role",
  security,
  request: { params: idParam, ...jsonBody(updateAdminUserRequestSchema) },
  responses: {
    200: json(adminUserSchema, 'The changed account.'),
    404: jsonError('No such account (NOT_FOUND).'),
    409: jsonError('The last administrator must stay one (CONFLICT).'),
    ...errors,
  },
});

const deleteUserRoute = createRoute({
  method: 'delete',
  path: '/admin/users/{id}',
  tags,
  summary: 'Delete an account and all its data',
  description:
    'Bookmarks, collections, cockpit, shares, tokens and webhooks of the account are deleted.',
  security,
  request: { params: idParam },
  responses: {
    204: { description: 'Deleted.' },
    404: jsonError('No such account (NOT_FOUND).'),
    409: jsonError('Your own account or the last administrator (CONFLICT).'),
    ...errors,
  },
});

const resetLinkRoute = createRoute({
  method: 'post',
  path: '/admin/users/{id}/reset-link',
  tags,
  summary: 'Create a password reset link',
  description:
    'Valid for 24 hours, single use; replaces earlier reset links of the account. Give it to the person yourself – Hort sends no email.',
  security,
  request: { params: idParam },
  responses: {
    201: json(createdLinkSchema, 'The link (shown once).'),
    404: jsonError('No such account (NOT_FOUND).'),
    ...errors,
  },
});

const registrationRoute = createRoute({
  method: 'get',
  path: '/admin/registration',
  tags,
  summary: 'Whether anyone may register',
  security,
  responses: { 200: json(registrationSettingsSchema, 'Registration state.'), ...errors },
});

const setRegistrationRoute = createRoute({
  method: 'put',
  path: '/admin/registration',
  tags,
  summary: 'Open or close registration',
  description: 'Invite links work also while registration is closed.',
  security,
  request: jsonBody(registrationSettingsSchema),
  responses: { 200: json(registrationSettingsSchema, 'The new state.'), ...errors },
});

const listInvitesRoute = createRoute({
  method: 'get',
  path: '/admin/invites',
  tags,
  summary: 'Open invite links',
  security,
  responses: { 200: json(inviteListSchema, 'Unused, unexpired invites.'), ...errors },
});

const createInviteRoute = createRoute({
  method: 'post',
  path: '/admin/invites',
  tags,
  summary: 'Create an invite link',
  description: 'Single use, 1–30 days (default 7). The account gets the given role.',
  security,
  request: jsonBody(createInviteRequestSchema),
  responses: { 201: json(createdLinkSchema, 'The link (shown once).'), ...errors },
});

const deleteInviteRoute = createRoute({
  method: 'delete',
  path: '/admin/invites/{id}',
  tags,
  summary: 'Revoke an invite link',
  security,
  request: { params: idParam },
  responses: {
    204: { description: 'Revoked.' },
    404: jsonError('No such invite (NOT_FOUND).'),
    ...errors,
  },
});

export function adminUserRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(listUsersRoute, (c) => {
    requireAdminSession(c);
    return c.json({ items: listUsers(c.var.deps.db) }, 200);
  });
  router.openapi(updateUserRoute, (c) => {
    requireAdminSession(c);
    return c.json(
      setUserRole(c.var.deps.db, c.req.valid('param').id, c.req.valid('json').role),
      200,
    );
  });
  router.openapi(deleteUserRoute, (c) => {
    const admin = requireAdminSession(c);
    deleteUser(c.var.deps.db, admin.id, c.req.valid('param').id);
    return c.body(null, 204);
  });
  router.openapi(resetLinkRoute, (c) => {
    const admin = requireAdminSession(c);
    return c.json(createResetLink(c.var.deps.db, admin.id, c.req.valid('param').id), 201);
  });
  router.openapi(registrationRoute, (c) => {
    requireAdminSession(c);
    return c.json({ open: isRegistrationOpen(c.var.deps.db) }, 200);
  });
  router.openapi(setRegistrationRoute, (c) => {
    requireAdminSession(c);
    setRegistrationOpen(c.var.deps.db, c.req.valid('json').open);
    return c.json({ open: isRegistrationOpen(c.var.deps.db) }, 200);
  });
  router.openapi(listInvitesRoute, (c) => {
    requireAdminSession(c);
    return c.json({ items: listInvites(c.var.deps.db) }, 200);
  });
  router.openapi(createInviteRoute, (c) => {
    const admin = requireAdminSession(c);
    return c.json(createInvite(c.var.deps.db, admin.id, c.req.valid('json')), 201);
  });
  router.openapi(deleteInviteRoute, (c) => {
    requireAdminSession(c);
    deleteInvite(c.var.deps.db, c.req.valid('param').id);
    return c.body(null, 204);
  });
  return router;
}
