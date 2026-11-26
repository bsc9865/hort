import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, archives, asc, bookmarks, eq, ne, snapshots } from '@hort/db';
import {
  archiveSummarySchema,
  runArchiveResponseSchema,
  snapshotListResponseSchema,
  SNAPSHOT_KINDS,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import {
  enqueueArchive,
  findOwnSnapshot,
  scheduleBacklog,
  summarizeArchive,
} from '../archive/service.js';
import { AppError } from '../errors.js';
import { json, jsonError, security } from './openapi.js';

/**
 * Archived pages are shown in a sandbox: no scripts, an opaque origin, nothing loaded from
 * elsewhere (resources are inlined as data URIs), framable only by Hort itself (ADR 0032).
 */
export const SNAPSHOT_CSP =
  "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; frame-ancestors 'self'";

const idParam = (name: string) =>
  z.object({
    id: z
      .string()
      .min(1)
      .openapi({ param: { name, in: 'path' } }),
  });

const archiveNowRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/archive',
  tags: ['Archive'],
  summary: 'Archive a bookmark now',
  description:
    'Queues a new capture of the page (single-file HTML, reader view, screenshot, PDF if enabled). Watch `archive.state` on the bookmark.',
  security,
  request: { params: idParam('id') },
  responses: {
    202: { description: 'Queued.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark, or it is in the trash (NOT_FOUND).'),
    409: jsonError('Archiving is not available on this server (CONFLICT).'),
  },
});

const listRoute = createRoute({
  method: 'get',
  path: '/bookmarks/{id}/snapshots',
  tags: ['Archive'],
  summary: 'Snapshots of a bookmark',
  security,
  request: { params: idParam('id') },
  responses: {
    200: json(snapshotListResponseSchema, 'Archive state and stored files.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const contentRoute = createRoute({
  method: 'get',
  path: '/snapshots/{id}/content',
  tags: ['Archive'],
  summary: 'Content of a snapshot',
  description:
    'Serves the archived file. HTML is served with a sandboxing Content-Security-Policy: no scripts run and nothing is loaded from other sites.',
  security,
  request: { params: idParam('id') },
  responses: {
    200: { description: 'The file (HTML, JPEG or PDF).' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such snapshot (NOT_FOUND).'),
  },
});

const runRoute = createRoute({
  method: 'post',
  path: '/archive/run',
  tags: ['Archive'],
  summary: 'Archive all bookmarks without an archive',
  description:
    'Queues every bookmark that has no archive yet (or a failed one). Runs in the background, one page at a time, after other work.',
  security,
  responses: {
    202: json(runArchiveResponseSchema, 'Number of bookmarks queued.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    409: jsonError('Archiving is not available on this server (CONFLICT).'),
  },
});

const summaryRoute = createRoute({
  method: 'get',
  path: '/archive/summary',
  tags: ['Archive'],
  summary: 'Archive counts and space used',
  security,
  responses: {
    200: json(archiveSummarySchema, 'Counts per state and bytes used.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function archiveRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(archiveNowRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    if (!services.archive.available) throw new AppError('CONFLICT', 'Archiving is not available');
    const row = db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.id, c.req.valid('param').id),
          eq(bookmarks.userId, user.id),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .get();
    if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
    // Asked for explicitly: ahead of the backlog.
    enqueueArchive(db, row.id, 0);
    services.worker.notify();
    return c.body(null, 202);
  });

  router.openapi(listRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const id = c.req.valid('param').id;
    const owned = db
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, user.id)))
      .get();
    if (!owned) throw new AppError('NOT_FOUND', 'Bookmark not found');
    const archive = db.select().from(archives).where(eq(archives.bookmarkId, id)).get();
    const rows = db
      .select()
      .from(snapshots)
      .where(eq(snapshots.bookmarkId, id))
      .orderBy(asc(snapshots.kind))
      .all()
      .sort((a, b) => SNAPSHOT_KINDS.indexOf(a.kind) - SNAPSHOT_KINDS.indexOf(b.kind));
    return c.json(
      {
        archive: archive
          ? {
              state: archive.state,
              reason: archive.reason,
              httpStatus: archive.httpStatus,
              archivedAt: archive.archivedAt?.toISOString() ?? null,
              size: archive.size,
            }
          : null,
        finalUrl: archive?.finalUrl ?? null,
        title: archive?.title ?? null,
        items: rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          mimeType: row.mimeType,
          size: row.size,
          contentHash: row.contentHash,
          createdAt: row.createdAt.toISOString(),
          url: `/api/snapshots/${row.id}/content`,
        })),
      },
      200,
    );
  });

  router.openapi(contentRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const snapshot = findOwnSnapshot(db, user.id, c.req.valid('param').id);
    if (!snapshot) throw new AppError('NOT_FOUND', 'Snapshot not found');
    let stream: ReadableStream<Uint8Array>;
    try {
      const nodeStream = createReadStream(services.archive.files.path(snapshot.file));
      stream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
    } catch {
      throw new AppError('NOT_FOUND', 'Snapshot file missing');
    }
    const type = snapshot.mimeType === 'text/html' ? 'text/html; charset=utf-8' : snapshot.mimeType;
    return c.body(stream, 200, {
      'Content-Type': type,
      'Content-Length': String(snapshot.size),
      // Content-addressed and replaced by new ids on re-archiving.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  router.openapi(runRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    if (!services.archive.available) throw new AppError('CONFLICT', 'Archiving is not available');
    const scheduled = scheduleBacklog(db, user.id);
    services.worker.notify();
    return c.json({ scheduled }, 202);
  });

  router.openapi(summaryRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    return c.json({ available: services.archive.available, ...summarizeArchive(db, user.id) }, 200);
  });

  return router;
}
