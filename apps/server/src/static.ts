import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from './app.js';

const IMMUTABLE = 'public, max-age=31536000, immutable';
const SHORT = 'public, max-age=3600';
/** Always revalidated: browsers must see a new service worker or manifest right away. */
const REVALIDATE = new Set(['/sw.js', '/manifest.webmanifest']);

const isApiPath = (path: string) => path === '/api' || path.startsWith('/api/');
const noop = () => Promise.resolve();

/**
 * Serves the built web app from `webDir`: hashed assets are cached forever, HTML is always
 * revalidated, and every other non-API GET falls back to index.html so client-side routes
 * work on reload. Returns false when no build exists (development with the Vite dev server).
 */
export function mountWebApp(app: OpenAPIHono<AppEnv>, webDir: string): boolean {
  if (!existsSync(join(webDir, 'index.html'))) return false;

  const serveFile = serveStatic<AppEnv>({ root: webDir });
  const serveIndex = serveStatic<AppEnv>({ root: webDir, path: 'index.html' });

  const webApp = createMiddleware<AppEnv>(async (c, next) => {
    if (isApiPath(c.req.path) || (c.req.method !== 'GET' && c.req.method !== 'HEAD')) {
      return next();
    }
    const isAsset = c.req.path.startsWith('/assets/');
    let res = await serveFile(c, noop);
    // Missing hashed assets must 404 instead of returning HTML (avoids caching wrong content).
    if (!res && !isAsset) res = await serveIndex(c, noop);
    if (!res) return next();

    const isHtml = res.headers.get('content-type')?.includes('text/html') ?? false;
    const cacheControl = isAsset
      ? IMMUTABLE
      : isHtml || REVALIDATE.has(c.req.path)
        ? 'no-cache'
        : SHORT;
    res.headers.set('Cache-Control', cacheControl);
    if (c.req.path === '/manifest.webmanifest') {
      res.headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
    }
    return res;
  });

  app.use('*', webApp);
  return true;
}
