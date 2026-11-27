import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { InvalidImportFileError, parseImportFile } from '@hort/importers';
import { IMPORT_MAX_BYTES, importResultSchema } from '@hort/shared';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { decodeHtml } from '../fetch/html.js';
import { applyHortImport } from '../imports/hort-json.js';
import { applyImport } from '../imports/service.js';
import { json, jsonError, security } from './openapi.js';

const importRoute = createRoute({
  method: 'post',
  path: '/imports',
  tags: ['Import & export'],
  summary: 'Import a bookmarks file (browsers, bookmark services, Hort JSON export)',
  description:
    "Recognizes the format by content: the HTML bookmarks export of browsers and most services (Netscape format), Raindrop.io CSV, Pocket (CSV/ZIP or the classic HTML), Pinboard JSON, Instapaper CSV, Linkwarden JSON, Karakeep JSON, Omnivore (ZIP or metadata JSON) and Hort's own JSON export (complete restore with new ids; cockpit tabs are appended). Folders become nested collections, read state and favorites are kept, duplicate URLs within the file are merged. Runs in one transaction; favicons and preview images follow in the background. The response names the recognized `format`.",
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
            skipDuplicates: z
              .enum(['true', 'false'])
              .optional()
              .openapi({ description: 'Skip URLs that are already saved (default true).' }),
          }),
        },
      },
    },
  },
  responses: {
    200: json(importResultSchema, 'Summary of the import.'),
    400: jsonError('No file (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    413: jsonError('File too large (FILE_TOO_LARGE).'),
    422: jsonError('Not a bookmarks file (INVALID_IMPORT_FILE).'),
  },
});

export function importRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  // Applied before multipart parsing, so oversized uploads are rejected early.
  router.use(
    '/imports',
    bodyLimit({
      maxSize: IMPORT_MAX_BYTES + 64 * 1024, // multipart overhead on top of the file
      onError: () => {
        throw new AppError('FILE_TOO_LARGE', 'Import file too large');
      },
    }),
  );
  router.openapi(importRoute, async (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const form = c.req.valid('form');
    if (form.file.size > IMPORT_MAX_BYTES)
      throw new AppError('FILE_TOO_LARGE', 'Import file too large');

    const buffer = Buffer.from(await form.file.arrayBuffer());
    const options = { skipDuplicates: form.skipDuplicates !== 'false' };
    let result;
    try {
      // Recognized by content: Hort's own JSON export (restore) or another tool's export.
      const detected = parseImportFile(buffer, (data) => decodeHtml(data, form.file.type));
      result =
        detected.format === 'hort'
          ? { format: detected.format, ...applyHortImport(db, user.id, detected.data, options) }
          : {
              format: detected.format,
              ...applyImport(db, services.assets, user.id, detected.parsed, options),
            };
    } catch (error) {
      if (error instanceof InvalidImportFileError) {
        throw new AppError('INVALID_IMPORT_FILE', error.message);
      }
      throw error;
    }
    services.worker.notify();
    return c.json(result, 200);
  });
  return router;
}
