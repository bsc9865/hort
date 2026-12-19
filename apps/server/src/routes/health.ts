import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import { healthResponseSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { expectedOrigin } from '../auth/request-info.js';

const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  tags: ['System'],
  summary: 'Liveness check',
  description:
    '`origin` is the address this Hort is reached at (`PUBLIC_URL` when set). Apps that show the web interface from their own address (the desktop and iPhone app) build links from it.',
  responses: {
    200: {
      description: 'The server is running.',
      content: { 'application/json': { schema: healthResponseSchema } },
    },
  },
});

export function healthRoutes(version: string) {
  return new OpenAPIHono<AppEnv>().openapi(healthRoute, (c) =>
    c.json({ status: 'ok' as const, version, origin: expectedOrigin(c) }, 200),
  );
}
