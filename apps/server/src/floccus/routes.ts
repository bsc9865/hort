import { and, eq, floccusFiles } from '@hort/db';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../app.js';
import { tokenAllows } from '../auth/middleware.js';
import { validateApiToken } from '../auth/api-tokens.js';
import { AppError } from '../errors.js';
import { applyTree, buildTree } from './sync.js';
import { readXbel, writeXbel, XbelError } from './xbel.js';

/** Largest bookmarks file accepted from Floccus. */
const XBEL_MAX_BYTES = 20 * 1024 * 1024;
/** Largest helper file (Floccus' lock file). */
const SMALL_FILE_MAX = 16 * 1024;
/** Floccus writes one lock file; a few more are tolerated. */
const SMALL_FILES_MAX = 20;

const unauthorized = () =>
  new Response('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Hort", charset="UTF-8"' },
  });

/**
 * WebDAV endpoint for Floccus (ADR 0069): `/dav/<name>.xbel` is the bookmarks file, other names
 * are small helper files (the lock). Basic auth: any user name, an API token as password; a
 * read-only token can download but not upload.
 */
export function floccusRoutes() {
  const router = new Hono<AppEnv>();

  // Before reading anything: the bookmarks file may be large, helper files are tiny.
  router.use(
    '*',
    bodyLimit({
      maxSize: XBEL_MAX_BYTES,
      onError: () => {
        throw new AppError('FILE_TOO_LARGE', 'File too large');
      },
    }),
  );

  router.use('*', async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const match = /^Basic\s+(\S+)$/i.exec(header);
    if (!match?.[1]) return unauthorized();
    const decoded = Buffer.from(match[1], 'base64').toString('utf8');
    const password = decoded.slice(decoded.indexOf(':') + 1);
    const result = validateApiToken(c.var.deps.db, password);
    if (!result) return unauthorized();
    // Reading methods only for read tokens; the API's write rules apply as for /bookmarks.
    if (!tokenAllows(result.token.scope, c.req.method, '/bookmarks')) {
      throw new AppError('FORBIDDEN', 'Not allowed with this API token');
    }
    c.set('user', result.user);
    c.set('apiToken', result.token);
    await next();
  });

  router.on(['OPTIONS'], '*', (c) =>
    c.body(null, 200, { DAV: '1', Allow: 'OPTIONS, GET, HEAD, PUT, DELETE' }),
  );

  router.on(['GET', 'HEAD', 'PUT', 'DELETE'], '/:name', async (c) => {
    const user = c.var.user;
    if (!user) return unauthorized();
    const { db } = c.var.deps;
    const name = c.req.param('name');
    if (!/^[\w.-]{1,100}$/.test(name)) throw new AppError('NOT_FOUND', 'No such file');
    const method = c.req.method;

    if (name.toLowerCase().endsWith('.xbel')) {
      if (method === 'GET' || method === 'HEAD') {
        const { nodes, highestId } = buildTree(db, user.id);
        const xml = writeXbel(nodes, highestId);
        const headers = {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'no-store',
        };
        return method === 'HEAD' ? c.body(null, 200, headers) : c.body(xml, 200, headers);
      }
      if (method === 'PUT') {
        const body = await c.req.arrayBuffer();
        if (body.byteLength > XBEL_MAX_BYTES)
          throw new AppError('FILE_TOO_LARGE', 'File too large');
        try {
          applyTree(db, user.id, readXbel(Buffer.from(body).toString('utf8')));
        } catch (error) {
          if (error instanceof XbelError) throw new AppError('VALIDATION_FAILED', error.message);
          throw error;
        }
        c.var.deps.services.worker.notify();
        return c.body(null, 204);
      }
      // The bookmarks file itself is never deleted through WebDAV.
      return c.body(null, 405, { Allow: 'GET, HEAD, PUT' });
    }

    const where = and(eq(floccusFiles.userId, user.id), eq(floccusFiles.name, name));
    if (method === 'GET' || method === 'HEAD') {
      const file = db.select().from(floccusFiles).where(where).get();
      if (!file) return c.body(null, 404);
      const headers = {
        'Content-Type': 'application/octet-stream',
        'Last-Modified': file.updatedAt.toUTCString(),
      };
      return method === 'HEAD' ? c.body(null, 200, headers) : c.body(file.content, 200, headers);
    }
    if (method === 'PUT') {
      const content = await c.req.text();
      if (content.length > SMALL_FILE_MAX) throw new AppError('FILE_TOO_LARGE', 'File too large');
      const count = db
        .select({ name: floccusFiles.name })
        .from(floccusFiles)
        .where(eq(floccusFiles.userId, user.id))
        .all();
      if (count.length >= SMALL_FILES_MAX && !count.some((file) => file.name === name)) {
        throw new AppError('CONFLICT', 'Too many helper files');
      }
      db.insert(floccusFiles)
        .values({ userId: user.id, name, content })
        .onConflictDoUpdate({
          target: [floccusFiles.userId, floccusFiles.name],
          set: { content, updatedAt: new Date() },
        })
        .run();
      return c.body(null, 201);
    }
    db.delete(floccusFiles).where(where).run();
    return c.body(null, 204);
  });

  return router;
}
