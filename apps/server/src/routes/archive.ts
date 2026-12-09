import { createReadStream, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, archives, asc, bookmarks, eq, ne, readingProgress, snapshots } from '@hort/db';
import {
  archivePageRequestSchema,
  archiveSummarySchema,
  readerResponseSchema,
  readingProgressRequestSchema,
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
import { parseReaderDocument, sanitizeArticle } from '../archive/sanitize.js';
import { AppError } from '../errors.js';
import { buildEpub } from '../export/epub.js';
import { epubFileName, readerChapters } from '../export/epub-service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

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

const archivePageRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/archive/page',
  tags: ['Archive'],
  summary: 'Archive a page as the browser shows it',
  description:
    'For pages behind a login (ADR 0095): the browser extension sends the page it has loaded, and the capture uses it instead of fetching the address. Images and styles are still loaded by the server. Replaces the previous archive copy.',
  security,
  request: { params: idParam('id'), ...jsonBody(archivePageRequestSchema) },
  responses: {
    202: { description: 'Queued.' },
    400: jsonError('Empty or too large (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark, or it is in the trash (NOT_FOUND).'),
    409: jsonError('Archiving is not available on this server (CONFLICT).'),
  },
});

const epubRoute = createRoute({
  method: 'get',
  path: '/bookmarks/{id}/epub',
  tags: ['Archive'],
  summary: 'The reader view as an e-book (EPUB)',
  description: 'For e-readers (ADR 0096); needs an archived reader view.',
  security,
  request: { params: idParam('id') },
  responses: {
    200: {
      description: 'The EPUB file.',
      content: { 'application/epub+zip': { schema: z.string() } },
    },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark, or no reader view yet (NOT_FOUND).'),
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

const readerRoute = createRoute({
  method: 'get',
  path: '/bookmarks/{id}/reader',
  tags: ['Archive'],
  summary: 'Reader view of a bookmark',
  description:
    'The article from the archived page, sanitized against an allowlist (text structure, links, inlined images – no scripts or styles), with the saved reading position.',
  security,
  request: { params: idParam('id') },
  responses: {
    200: json(readerResponseSchema, 'Article and reading state.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark, or no reader view archived (NOT_FOUND).'),
  },
});

const progressRoute = createRoute({
  method: 'put',
  path: '/bookmarks/{id}/progress',
  tags: ['Archive'],
  summary: 'Save the reading position',
  description:
    'Stores how far the reader view was scrolled (0–1). An unread bookmark becomes `reading`; marking it `read` is up to the client (`PATCH /bookmarks/{id}`).',
  security,
  request: { params: idParam('id'), ...jsonBody(readingProgressRequestSchema) },
  responses: {
    204: { description: 'Saved.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const WORDS_PER_MINUTE = 220;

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

  router.openapi(archivePageRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    if (!services.archive.available) throw new AppError('CONFLICT', 'Archiving is not available');
    const row = db
      .select({ id: bookmarks.id, type: bookmarks.type })
      .from(bookmarks)
      .where(
        and(
          eq(bookmarks.id, c.req.valid('param').id),
          eq(bookmarks.userId, user.id),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .get();
    if (row?.type !== 'link') throw new AppError('NOT_FOUND', 'Bookmark not found');
    services.archive.files.putIncoming(row.id, c.req.valid('json').html);
    enqueueArchive(db, row.id, 0);
    services.worker.notify();
    return c.body(null, 202);
  });

  router.openapi(epubRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const [chapter] = readerChapters(db, services.archive.files, user.id, [
      c.req.valid('param').id,
    ]);
    if (!chapter) throw new AppError('NOT_FOUND', 'No reader view');
    const book = buildEpub({ title: chapter.title, lang: user.locale, chapters: [chapter] });
    return c.body(new Uint8Array(book), 200, {
      'Content-Type': 'application/epub+zip',
      'Content-Disposition': `attachment; filename="${epubFileName(chapter.title)}"`,
    });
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
              readable: rows.some((row) => row.kind === 'readable'),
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

  router.openapi(readerRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const id = c.req.valid('param').id;
    const bookmark = db
      .select()
      .from(bookmarks)
      .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, user.id)))
      .get();
    const snapshot = bookmark
      ? db
          .select({ file: snapshots.file })
          .from(snapshots)
          .where(and(eq(snapshots.bookmarkId, id), eq(snapshots.kind, 'readable')))
          .get()
      : undefined;
    if (!bookmark || !snapshot) throw new AppError('NOT_FOUND', 'No reader view');
    let stored: string;
    try {
      stored = readFileSync(services.archive.files.path(snapshot.file), 'utf8');
    } catch {
      throw new AppError('NOT_FOUND', 'Reader view file missing');
    }
    const parsed = parseReaderDocument(stored);
    const archive = db.select().from(archives).where(eq(archives.bookmarkId, id)).get();
    const progress = db
      .select({ progress: readingProgress.progress })
      .from(readingProgress)
      .where(eq(readingProgress.bookmarkId, id))
      .get();
    const words = parsed.text.split(/\s+/).filter(Boolean).length;
    return c.json(
      {
        title: archive?.title ?? (bookmark.title || bookmark.url),
        byline: parsed.byline,
        lang: parsed.lang,
        html: sanitizeArticle(parsed.body),
        words,
        minutes: Math.max(1, Math.round(words / WORDS_PER_MINUTE)),
        progress: progress?.progress ?? 0,
        readState: bookmark.readState,
        url: bookmark.url,
        archivedAt: archive?.archivedAt?.toISOString() ?? null,
      },
      200,
    );
  });

  router.openapi(progressRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const id = c.req.valid('param').id;
    const { progress } = c.req.valid('json');
    db.transaction((tx) => {
      const bookmark = tx
        .select({ readState: bookmarks.readState })
        .from(bookmarks)
        .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, user.id)))
        .get();
      if (!bookmark) throw new AppError('NOT_FOUND', 'Bookmark not found');
      tx.insert(readingProgress)
        .values({ bookmarkId: id, progress })
        .onConflictDoUpdate({
          target: readingProgress.bookmarkId,
          set: { progress, updatedAt: new Date() },
        })
        .run();
      if (bookmark.readState === 'unread') {
        tx.update(bookmarks).set({ readState: 'reading' }).where(eq(bookmarks.id, id)).run();
      }
    });
    return c.body(null, 204);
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
