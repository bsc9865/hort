import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { jsonError, security } from './openapi.js';

/** Applied to SVGs so embedded scripts cannot run, even when the file is opened directly. */
export const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

const assetRoute = createRoute({
  method: 'get',
  path: '/assets/{id}',
  tags: ['Assets'],
  summary: 'A cached image (favicon, preview image)',
  security,
  request: {
    params: z.object({
      id: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .openapi({ param: { name: 'id', in: 'path' }, description: 'SHA-256 of the content' }),
    }),
  },
  responses: {
    200: {
      description: 'The image.',
      content: { 'image/*': { schema: z.string().openapi({ format: 'binary' }) } },
    },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such asset (NOT_FOUND).'),
  },
});

/** Streams a stored asset (404 when missing). Content-addressed, so it is cached for good. */
export function sendAsset(c: Context<AppEnv>, id: string) {
  const { assets } = c.var.deps.services;
  const asset = assets.get(id);
  if (!asset) throw new AppError('NOT_FOUND', 'Asset not found');
  const stream = Readable.toWeb(createReadStream(assets.path(id))) as ReadableStream<Uint8Array>;
  return c.body(stream, 200, {
    'Content-Type': asset.mimeType,
    'Content-Length': String(asset.size),
    // Content-addressed: the URL changes whenever the content does.
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
}

export function assetRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(assetRoute, (c) => {
    requireUser(c);
    return sendAsset(c, c.req.valid('param').id);
  });
  return router;
}
