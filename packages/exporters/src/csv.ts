import type { ExportV1 } from '@hort/shared';
import { collectionPaths, tagNames, visibleBookmarks } from './model.js';

export const CSV_COLUMNS = [
  'url',
  'title',
  'description',
  'note',
  'tags',
  'collections',
  'status',
  'read_state',
  'pinned',
  'source',
  'created_at',
  'updated_at',
] as const;

/**
 * One CSV field (RFC 4180). Values that spreadsheets would evaluate as formulas
 * (=, +, -, @, tab, CR at the start) are prefixed with an apostrophe (CSV injection).
 */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** CSV with header, CRLF line endings and a UTF-8 BOM (so spreadsheets detect the encoding). */
export function toCsv(data: ExportV1): string {
  const tags = tagNames(data);
  const paths = collectionPaths(data);
  const rows = visibleBookmarks(data).map((b) =>
    [
      b.url,
      b.title,
      b.description,
      b.note,
      b.tags
        .map((t) => tags.get(t.tagId) ?? '')
        .filter(Boolean)
        .join(', '),
      b.collections
        .map((c) => paths.get(c.collectionId)?.join(' / ') ?? '')
        .filter(Boolean)
        .join('; '),
      b.status,
      b.readState,
      b.pinned ? 'true' : 'false',
      b.source,
      b.createdAt,
      b.updatedAt,
    ]
      .map(csvField)
      .join(','),
  );
  return `\uFEFF${[CSV_COLUMNS.join(','), ...rows].join('\r\n')}\r\n`;
}
