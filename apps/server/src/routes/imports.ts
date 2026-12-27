import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  hackerNewsImport,
  InvalidImportFileError,
  parseHackerNewsFavorites,
  parseImportFile,
} from '@hort/importers';
import { hackerNewsImportRequestSchema, IMPORT_MAX_BYTES, importResultSchema } from '@hort/shared';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { decodeHtml } from '../fetch/html.js';
import { FetchFailedError, UrlNotAllowedError } from '../fetch/safe-fetch.js';
import { applyHortImport } from '../imports/hort-json.js';
import { applyImport } from '../imports/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

/** Favorites pages read at most (30 stories each). */
const HACKERNEWS_PAGES_MAX = 10;

const importRoute = createRoute({
  method: 'post',
  path: '/imports',
  tags: ['Import & export'],
  summary: 'Import a bookmarks file (browsers, bookmark services, Hort JSON export)',
  description:
    "Recognizes the format by content: the HTML bookmarks export of browsers and most services (Netscape format), Raindrop.io CSV, Pocket (CSV/ZIP or the classic HTML), Pinboard JSON, Instapaper CSV, any CSV with a `url` column (Hort's CSV export too), Linkwarden JSON, Karakeep JSON, Omnivore (ZIP or metadata JSON), the archives of X/Twitter (bookmarks and likes), Reddit (saved posts and comments) and YouTube playlists from Google Takeout (Watch later included), and Hort's own JSON export (complete restore with new ids; cockpit tabs are appended, those equal to an existing tab are skipped with skipDuplicates). Folders become nested collections, read state and favorites are kept, duplicate URLs within the file are merged. Runs in one transaction; favicons and preview images follow in the background. The response names the recognized `format`.",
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

const hackerNewsRoute = createRoute({
  method: 'post',
  path: '/imports/hackernews',
  tags: ['Import & export'],
  summary: 'Import Hacker News favorites',
  description:
    'Hacker News has no export: Hort reads the public favorites pages of the user name (up to 300 stories) from news.ycombinator.com and imports them into the collection "Hacker News" (ADR 0068). Only this request goes out, when you ask for it.',
  security,
  request: jsonBody(hackerNewsImportRequestSchema),
  responses: {
    200: json(importResultSchema, 'Summary of the import.'),
    400: jsonError('Invalid user name (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    422: jsonError('No favorites found (INVALID_IMPORT_FILE).'),
    502: jsonError('Hacker News could not be reached (FETCH_FAILED).'),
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
        throw new AppError('INVALID_IMPORT_FILE', error.message, [
          { path: ['file'], code: error.reason },
        ]);
      }
      throw error;
    }
    services.worker.notify();
    return c.json(result, 200);
  });
  router.openapi(hackerNewsRoute, async (c) => {
    const user = requireUser(c);
    const { db, services, config } = c.var.deps;
    const { username, skipDuplicates } = c.req.valid('json');
    const items: { url: string; title: string }[] = [];
    for (let page = 1; page <= HACKERNEWS_PAGES_MAX; page += 1) {
      let html: string;
      try {
        const res = await services.watch.fetchPage(
          `${config.hackerNewsUrl}/favorites?id=${encodeURIComponent(username)}&p=${String(page)}`,
        );
        html = res.body.toString('utf8');
      } catch (error) {
        if (error instanceof FetchFailedError || error instanceof UrlNotAllowedError) {
          throw new AppError('FETCH_FAILED', 'Hacker News could not be reached');
        }
        throw error;
      }
      const parsed = parseHackerNewsFavorites(html);
      items.push(...parsed.items);
      if (!parsed.hasMore || parsed.items.length === 0) break;
    }
    let result;
    try {
      result = applyImport(db, services.assets, user.id, hackerNewsImport(items), {
        skipDuplicates,
      });
    } catch (error) {
      if (error instanceof InvalidImportFileError) {
        throw new AppError('INVALID_IMPORT_FILE', error.message, [
          { path: ['file'], code: error.reason },
        ]);
      }
      throw error;
    }
    services.worker.notify();
    return c.json({ format: 'hackernews' as const, ...result }, 200);
  });

  return router;
}
