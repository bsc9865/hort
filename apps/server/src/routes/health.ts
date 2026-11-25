import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import { healthResponseSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';

const healthRoute = createRoute({
  method: 'get',
  path: '/health',
  tags: ['System'],
  summary: 'Liveness check',
  responses: {
    200: {
      description: 'The server is running.',
      content: { 'application/json': { schema: healthResponseSchema } },
    },
  },
});

export function healthRoutes(version: string) {
  return new OpenAPIHono<AppEnv>().openapi(healthRoute, (c) =>
    c.json({ status: 'ok' as const, version }, 200),
  );
}
