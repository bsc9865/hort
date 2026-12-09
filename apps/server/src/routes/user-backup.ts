import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { updateUserBackupSchema, userBackupPolicySchema, userBackupSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireAdminSession } from '../auth/require-admin.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { enqueueUserBackup } from '../user-backup/job.js';
import {
  loadUserBackupPolicy,
  saveUserBackup,
  saveUserBackupPolicy,
  toApi,
} from '../user-backup/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const tags = ['Settings'];
const notAllowed = () =>
  new AppError('FORBIDDEN', 'Personal backups are switched off on this server');

const getRoute = createRoute({
  method: 'get',
  path: '/settings/backup',
  tags,
  summary: 'Your own automatic backup',
  description:
    'Your JSON export, daily or weekly, to a WebDAV folder of yours (e.g. Nextcloud) – ADR 0093. The password is never returned.',
  security,
  responses: {
    200: json(userBackupSchema, 'The settings and the last run.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const putRoute = createRoute({
  method: 'put',
  path: '/settings/backup',
  tags,
  summary: 'Set up your own automatic backup',
  description:
    'An omitted password stays, an empty one is removed. Addresses in private networks only work if the administrator allows them.',
  security,
  request: jsonBody(updateUserBackupSchema),
  responses: {
    200: json(userBackupSchema, 'The new settings.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    403: jsonError('Personal backups are switched off on this server (FORBIDDEN).'),
  },
});

const runRoute = createRoute({
  method: 'post',
  path: '/settings/backup/run',
  tags,
  summary: 'Back up now',
  security,
  responses: {
    202: json(z.object({ queued: z.boolean() }), 'Queued (false: one is already waiting).'),
    400: jsonError('No backup folder set up (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    403: jsonError('Personal backups are switched off on this server (FORBIDDEN).'),
  },
});

const adminErrors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Only administrators, only with a browser session (FORBIDDEN).'),
};

const policyGet = createRoute({
  method: 'get',
  path: '/admin/user-backups',
  tags: ['Administration'],
  summary: 'May people set up their own backups?',
  security,
  responses: { 200: json(userBackupPolicySchema, 'The switch.'), ...adminErrors },
});

const policyPut = createRoute({
  method: 'put',
  path: '/admin/user-backups',
  tags: ['Administration'],
  summary: 'Allow or forbid personal backups',
  description: 'Switched off, no personal backup runs; the settings people made are kept.',
  security,
  request: jsonBody(userBackupPolicySchema),
  responses: { 200: json(userBackupPolicySchema, 'The new switch.'), ...adminErrors },
});

export function userBackupRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(getRoute, (c) => {
    const user = requireUser(c);
    return c.json(toApi(c.var.deps.db, user.id), 200);
  });
  router.openapi(putRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    if (!loadUserBackupPolicy(db).allowed) throw notAllowed();
    saveUserBackup(db, user.id, c.req.valid('json'));
    return c.json(toApi(db, user.id), 200);
  });
  router.openapi(runRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    if (!loadUserBackupPolicy(db).allowed) throw notAllowed();
    if (toApi(db, user.id).url === '') {
      throw new AppError('VALIDATION_FAILED', 'No backup folder set up');
    }
    const queued = enqueueUserBackup(db, user.id);
    services.worker.notify();
    return c.json({ queued }, 202);
  });
  router.openapi(policyGet, (c) => {
    requireAdminSession(c);
    return c.json(loadUserBackupPolicy(c.var.deps.db), 200);
  });
  router.openapi(policyPut, (c) => {
    requireAdminSession(c);
    return c.json(saveUserBackupPolicy(c.var.deps.db, c.req.valid('json')), 200);
  });
  return router;
}
