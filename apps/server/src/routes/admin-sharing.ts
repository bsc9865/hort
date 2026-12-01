import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { sharingSettingsSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireAdminSession } from '../auth/require-admin.js';
import { loadSharingSettings, saveSharingSettings } from '../sharing/settings.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const adminErrors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Only administrators, only with a browser session (FORBIDDEN).'),
};

const getRoute = createRoute({
  method: 'get',
  path: '/admin/sharing',
  tags: ['Administration'],
  summary: 'Public links and feeds',
  description:
    'Whether people may share collections and cockpit tabs by public link, and publish RSS feeds (ADR 0082).',
  security,
  responses: { 200: json(sharingSettingsSchema, 'The settings.'), ...adminErrors },
});

const putRoute = createRoute({
  method: 'put',
  path: '/admin/sharing',
  tags: ['Administration'],
  summary: 'Allow or forbid public links and feeds',
  description:
    'Switched off, no new links or feeds can be made and existing ones answer 404 – they are kept and work again when switched back on.',
  security,
  request: jsonBody(sharingSettingsSchema),
  responses: { 200: json(sharingSettingsSchema, 'The new settings.'), ...adminErrors },
});

export function adminSharingRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(getRoute, (c) => {
    requireAdminSession(c);
    return c.json(loadSharingSettings(c.var.deps.db), 200);
  });
  router.openapi(putRoute, (c) => {
    requireAdminSession(c);
    return c.json(saveSharingSettings(c.var.deps.db, c.req.valid('json')), 200);
  });
  return router;
}
