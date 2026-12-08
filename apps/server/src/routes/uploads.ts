import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, bookmarks, eq, uuidv7, type Db } from '@hort/db';
import {
  BOOKMARK_NOTE_MAX,
  BOOKMARK_TITLE_MAX,
  bookmarkSchema,
  colorBucket,
  createNoteRequestSchema,
  setImageColorSchema,
  tagListSchema,
} from '@hort/shared';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../app.js';
import { sniffImageType } from '../assets/store.js';
import { requireUser } from '../auth/require-user.js';
import { setBookmarkCollections } from '../bookmarks/collections.js';
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';
import { setBookmarkTags } from '../bookmarks/tags.js';
import { enqueueAiIndex } from '../ai/job.js';
import { AppError } from '../errors.js';
import { EPUB_MIME } from '../uploads/epub-text.js';
import { enqueuePdfText } from '../uploads/pdf-text.js';
import { showsInline, uploadKind } from '../uploads/store.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';
import { newId } from '../sync/client-id.js';

const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});

const noteRoute = createRoute({
  method: 'post',
  path: '/notes',
  tags: ['Bookmarks'],
  summary: 'Save a note',
  description:
    'A bookmark of type `note` without a web address (its `url` is `hort:note/<id>`): a title and Markdown text, with tags and collections like any bookmark (ADR 0060).',
  security,
  request: jsonBody(createNoteRequestSchema),
  responses: {
    201: json(bookmarkSchema, 'The new note.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const uploadRoute = createRoute({
  method: 'post',
  path: '/uploads',
  tags: ['Bookmarks'],
  summary: 'Upload a file, image or PDF',
  description:
    'Saves the file as a bookmark of type `image`, `pdf` (detected from the bytes) or `file`. Up to 25 MB by default (UPLOAD_MAX_MB). `tags` is a comma-separated list. Images are their own preview. The file is served to its owner at `file.url` (ADR 0060).',
  security,
  request: {
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: z.object({
            file: z
              .custom<File>((value) => value instanceof File, { error: 'A file is required' })
              .openapi({ type: 'string', format: 'binary' }),
            title: z.string().max(BOOKMARK_TITLE_MAX).optional(),
            note: z.string().max(BOOKMARK_NOTE_MAX).optional(),
            tags: z.string().max(5000).optional(),
            collectionId: z.string().max(64).optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: json(bookmarkSchema, 'The new bookmark.'),
    400: jsonError('No file or invalid fields (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    413: jsonError('File too large (FILE_TOO_LARGE).'),
  },
});

const fileRoute = createRoute({
  method: 'get',
  path: '/bookmarks/{id}/file',
  tags: ['Bookmarks'],
  summary: 'The uploaded file of a bookmark',
  description:
    'PDFs, common images and plain text open in the browser; other types download. Owner only. Add `?download` to always download.',
  security,
  request: { params: idParam },
  responses: {
    200: {
      description: 'The file.',
      content: { 'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) } },
    },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark, or no file (NOT_FOUND).'),
  },
});

const colorRoute = createRoute({
  method: 'put',
  path: '/bookmarks/{id}/color',
  tags: ['Bookmarks'],
  summary: 'Set the main color of an image bookmark',
  description:
    'The web app measures the main color of an uploaded image and stores it here, so `color:blue` finds the image (ADR 0072). Images only.',
  security,
  request: { params: idParam, ...jsonBody(setImageColorSchema) },
  responses: {
    200: json(bookmarkSchema, 'The bookmark with its color.'),
    400: jsonError('Not an image bookmark (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

/**
 * CSP for a served upload (set in app.ts after the global headers): nothing may run or load.
 * PDFs need the browser's own viewer, which a sandbox would block; it runs no document scripts.
 */
export function fileCsp(contentType: string | null): string {
  return contentType === 'application/pdf'
    ? "default-src 'none'; object-src 'self'"
    : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";
}

/** Safe for Content-Disposition: ASCII fallback plus the UTF-8 name (RFC 6266). */
function disposition(kind: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** A file name without paths or control characters, at most 255 characters. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    // eslint-disable-next-line no-control-regex -- control characters are exactly what must go.
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255);
  return cleaned === '' ? 'file' : cleaned;
}

function created(db: Db, userId: string, id: string) {
  const row = db.select().from(bookmarks).where(eq(bookmarks.id, id)).get();
  if (!row) throw new AppError('INTERNAL', 'Bookmark vanished');
  emitBookmarkEvent(db, userId, 'bookmark.created', [id]);
  return toApiBookmark(row, loadRelations(db, userId, [id]).get(id));
}

export function uploadRoutes(maxBytes: number) {
  const router = new OpenAPIHono<AppEnv>();
  // Rejects oversized uploads before multipart parsing (plus room for the multipart overhead;
  // the exact limit is checked below).
  router.use(
    '/uploads',
    bodyLimit({
      maxSize: maxBytes + 256 * 1024,
      onError: () => {
        throw new AppError('FILE_TOO_LARGE', 'File too large');
      },
    }),
  );

  router.openapi(noteRoute, (c) => {
    const user = requireUser(c);
    const { db, config, services } = c.var.deps;
    const body = c.req.valid('json');
    const id = newId(db, bookmarks, body.id);
    db.transaction((tx) => {
      tx.insert(bookmarks)
        .values({
          id,
          userId: user.id,
          url: `hort:note/${id}`,
          normalizedUrl: `hort:note/${id}`,
          type: 'note',
          title: body.title,
          note: body.note,
          source: 'web',
          metadataState: 'done',
        })
        .run();
      if (body.tags) setBookmarkTags(tx, user.id, id, body.tags);
      if (body.collectionIds) setBookmarkCollections(tx, user.id, id, body.collectionIds);
    });
    if (enqueueAiIndex(db, config)) services.worker.notify();
    return c.json(created(db, user.id, id), 201);
  });

  router.openapi(uploadRoute, async (c) => {
    const user = requireUser(c);
    const { db, config, services } = c.var.deps;
    const form = c.req.valid('form');
    if (form.file.size > config.uploadMaxBytes) {
      throw new AppError('FILE_TOO_LARGE', 'File too large');
    }
    const tags = tagListSchema.safeParse(
      (form.tags ?? '')
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    );
    if (!tags.success) throw new AppError('VALIDATION_FAILED', 'Invalid tags');
    const data = Buffer.from(await form.file.arrayBuffer());
    if (data.length === 0) throw new AppError('VALIDATION_FAILED', 'The file is empty');
    const imageType = sniffImageType(data);
    const kind = uploadKind(data, imageType);
    // Never trust the browser's type for what is shown inline; detected types win.
    const mimeType =
      kind.mimeType ??
      (form.file.type && /^[\w.+-]+\/[\w.+-]+$/.test(form.file.type)
        ? form.file.type
        : 'application/octet-stream');
    const fileId = services.uploads.save(data);
    const fileName = cleanFileName(form.file.name);
    const title = form.title?.trim();
    const preview = kind.type === 'image' ? services.assets.save(data, mimeType).id : null;
    const id = uuidv7();
    db.transaction((tx) => {
      tx.insert(bookmarks)
        .values({
          id,
          userId: user.id,
          url: `hort:file/${id}`,
          normalizedUrl: `hort:file/${id}`,
          type: kind.type,
          title: title !== undefined && title !== '' ? title : fileName,
          note: form.note ?? '',
          source: 'web',
          metadataState: 'done',
          fileId,
          fileName,
          fileMime: mimeType,
          fileSize: data.length,
          previewImageAssetId: preview,
        })
        .run();
      if (tags.data.length > 0) setBookmarkTags(tx, user.id, id, tags.data);
      if (form.collectionId) setBookmarkCollections(tx, user.id, id, [form.collectionId]);
    });
    // PDFs become searchable once their text is extracted (ADR 0067).
    // PDFs and e-books: their text goes into the full-text search.
    if (kind.type === 'pdf' || mimeType === EPUB_MIME) enqueuePdfText(db, id);
    enqueueAiIndex(db, config);
    services.worker.notify();
    return c.json(created(db, user.id, id), 201);
  });

  router.openapi(fileRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const row = db
      .select()
      .from(bookmarks)
      .where(and(eq(bookmarks.id, c.req.valid('param').id), eq(bookmarks.userId, user.id)))
      .get();
    if (!row?.fileId || !services.uploads.has(row.fileId)) {
      throw new AppError('NOT_FOUND', 'No file');
    }
    const mimeType = row.fileMime ?? 'application/octet-stream';
    const inline = showsInline(mimeType) && c.req.query('download') === undefined;
    const stream = Readable.toWeb(
      createReadStream(services.uploads.path(row.fileId)),
    ) as ReadableStream<Uint8Array>;
    return c.body(stream, 200, {
      'Content-Type': inline ? mimeType : 'application/octet-stream',
      'Content-Length': String(row.fileSize ?? 0),
      'Content-Disposition': disposition(inline ? 'inline' : 'attachment', row.fileName ?? 'file'),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  router.openapi(colorRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    const { color } = c.req.valid('json');
    const row = db
      .select({ type: bookmarks.type })
      .from(bookmarks)
      .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, user.id)))
      .get();
    if (!row) throw new AppError('NOT_FOUND', 'No such bookmark');
    if (row.type !== 'image') throw new AppError('VALIDATION_FAILED', 'Only images have a color');
    const hex = color.toLowerCase();
    db.update(bookmarks)
      .set({ fileColor: hex, fileColorBucket: colorBucket(hex) })
      .where(eq(bookmarks.id, id))
      .run();
    const updated = db.select().from(bookmarks).where(eq(bookmarks.id, id)).get();
    if (!updated) throw new AppError('INTERNAL', 'Bookmark vanished');
    return c.json(toApiBookmark(updated, loadRelations(db, user.id, [id]).get(id)), 200);
  });

  return router;
}
