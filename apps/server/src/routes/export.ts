import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { toCsv, toMarkdown, toNetscapeHtml, toObsidianFiles } from '@hort/exporters';
import { resources } from '@hort/i18n';
import { exportFormatSchema, exportV1Schema, htmlExportStructureSchema } from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { zipInMemory } from '../backup/zip-writer.js';
import { buildExport } from '../export/build.js';
import { jsonError, security } from './openapi.js';

const CONTENT_TYPES = {
  json: { type: 'application/json; charset=utf-8', extension: 'json' },
  html: { type: 'text/html; charset=utf-8', extension: 'html' },
  csv: { type: 'text/csv; charset=utf-8', extension: 'csv' },
  markdown: { type: 'text/markdown; charset=utf-8', extension: 'md' },
  obsidian: { type: 'application/zip', extension: 'zip' },
} as const;

const exportRoute = createRoute({
  method: 'get',
  path: '/export',
  tags: ['Import & export'],
  summary: 'Download all your bookmarks',
  description:
    '`json` is the complete, versioned Hort export (backup/restore, see docs/export-format.md). `html` (Netscape bookmark file) imports into browsers and most services; `structure=cockpit` uses tabs and groups as folders instead of collections. `csv` and `markdown` are for spreadsheets and notes. `obsidian` is a ZIP with one Markdown note per bookmark (front matter, note, highlights), in folders per collection – for Obsidian or any Markdown notes app. Only `json` contains the trash.',
  security,
  request: {
    query: z.object({
      format: exportFormatSchema.default('json'),
      structure: htmlExportStructureSchema.default('collections'),
    }),
  },
  responses: {
    200: {
      description: 'The export file (Content-Disposition: attachment).',
      content: {
        'application/json': { schema: exportV1Schema },
        'text/html': { schema: z.string() },
        'text/csv': { schema: z.string() },
        'text/markdown': { schema: z.string() },
        'application/zip': { schema: z.string().openapi({ format: 'binary' }) },
      },
    },
    400: jsonError('Unknown format (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function exportRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(exportRoute, (c) => {
    const user = requireUser(c);
    const { db, version } = c.var.deps;
    const { format, structure } = c.req.valid('query');
    const data = buildExport(db, user.id, version);
    const labels = resources[user.locale].translation.export;

    const { type, extension } = CONTENT_TYPES[format];
    const date = data.exportedAt.slice(0, 10);
    const headers = {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="hort-export-${date}.${extension}"`,
      'Cache-Control': 'no-store',
    };
    if (format === 'obsidian') {
      const files = toObsidianFiles(data, {
        note: labels.obsidianNote,
        highlights: labels.obsidianHighlights,
      });
      const zip = zipInMemory(
        files.map((file) => ({
          name: `hort-${date}/${file.path}`,
          data: Buffer.from(file.content, 'utf8'),
        })),
      );
      return c.body(new Uint8Array(zip), 200, headers);
    }

    const body =
      format === 'json'
        ? `${JSON.stringify(data, null, 2)}\n`
        : format === 'html'
          ? toNetscapeHtml(data, structure)
          : format === 'csv'
            ? toCsv(data)
            : toMarkdown(data, {
                title: labels.markdownTitle,
                withoutCollection: labels.withoutCollection,
                tags: labels.tags,
              });

    return c.body(body, 200, headers);
  });
  return router;
}
