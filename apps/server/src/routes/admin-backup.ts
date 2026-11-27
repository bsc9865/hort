import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { backupStatusSchema, updateBackupSettingsSchema } from '@hort/shared';
import type { Context } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { enqueueBackup, isBackupRunning } from '../backup/job.js';
import {
  backupStatus,
  loadBackupSettings,
  localBackupPath,
  saveBackupSettings,
} from '../backup/service.js';
import { AppError } from '../errors.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const errors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Only administrators, only with a browser session (FORBIDDEN).'),
};

const statusRoute = createRoute({
  method: 'get',
  path: '/admin/backup',
  tags: ['Administration'],
  summary: 'Backup settings and state',
  description:
    'Secrets (WebDAV password, S3 secret key) are never returned, only whether they are set.',
  security,
  responses: {
    200: json(backupStatusSchema, 'Settings, last run, next run, local files.'),
    ...errors,
  },
});

const updateRoute = createRoute({
  method: 'put',
  path: '/admin/backup',
  tags: ['Administration'],
  summary: 'Change the backup settings',
  description:
    'Omitted `webdav.password` / `s3.secretAccessKey` keep the stored value; an empty string removes it. Saving does not start a backup for a time slot that has already passed.',
  security,
  request: jsonBody(updateBackupSettingsSchema),
  responses: {
    200: json(backupStatusSchema, 'The new state.'),
    400: jsonError('Invalid or incomplete target (VALIDATION_FAILED).'),
    ...errors,
  },
});

const runRoute = createRoute({
  method: 'post',
  path: '/admin/backup/run',
  tags: ['Administration'],
  summary: 'Back up now',
  description: 'Queues a backup to the configured target; poll `GET /admin/backup` for the result.',
  security,
  responses: { 202: json(backupStatusSchema, 'Queued (or already running).'), ...errors },
});

const fileRoute = createRoute({
  method: 'get',
  path: '/admin/backup/files/{name}',
  tags: ['Administration'],
  summary: 'Download a local backup',
  security,
  request: { params: z.object({ name: z.string() }) },
  responses: {
    200: { description: 'The backup archive (application/zip).' },
    404: jsonError('No such backup in the local folder (NOT_FOUND).'),
    ...errors,
  },
});

/** Backups hold every user's data and target credentials: admins with a session only. */
function requireAdminSession(c: Context<AppEnv>) {
  const user = requireUser(c);
  if (user.role !== 'admin' || !c.var.session) {
    throw new AppError('FORBIDDEN', 'Administrators only, with a browser session');
  }
  return user;
}

export function adminBackupRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  const deps = (c: Context<AppEnv>) => ({
    db: c.var.deps.db,
    dataDir: c.var.deps.config.dataDir,
    version: c.var.deps.version,
  });

  router.openapi(statusRoute, async (c) => {
    requireAdminSession(c);
    return c.json(await backupStatus(deps(c), isBackupRunning(c.var.deps.db)), 200);
  });
  router.openapi(updateRoute, async (c) => {
    requireAdminSession(c);
    saveBackupSettings(c.var.deps.db, c.req.valid('json'));
    return c.json(await backupStatus(deps(c), isBackupRunning(c.var.deps.db)), 200);
  });
  router.openapi(runRoute, async (c) => {
    requireAdminSession(c);
    enqueueBackup(c.var.deps.db);
    c.var.deps.services.worker.notify();
    return c.json(await backupStatus(deps(c), true), 202);
  });
  router.openapi(fileRoute, async (c) => {
    requireAdminSession(c);
    const { name } = c.req.valid('param');
    const path = localBackupPath(
      loadBackupSettings(c.var.deps.db),
      c.var.deps.config.dataDir,
      name,
    );
    const size = path
      ? await stat(path).then(
          (s) => s.size,
          () => null,
        )
      : null;
    if (!path || size === null) throw new AppError('NOT_FOUND', 'Backup not found');
    return c.body(Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>, 200, {
      'Content-Type': 'application/zip',
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    });
  });
  return router;
}
