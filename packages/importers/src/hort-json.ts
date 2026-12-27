import { EXPORT_FORMAT, exportV1Schema, type ExportV1 } from '@hort/shared';
import { InvalidImportFileError } from './netscape.js';

/** True if the text looks like a Hort JSON export (cheap check before full parsing). */
export function looksLikeHortExport(text: string): boolean {
  return text.trimStart().startsWith('{') && text.slice(0, 2000).includes(`"${EXPORT_FORMAT}"`);
}

/**
 * Parses and validates a Hort JSON export. Version 1 is the only version so far; later
 * versions will be migrated to the newest structure here, so old files always import.
 */
export function parseHortExport(text: string): ExportV1 {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (cause) {
    throw new InvalidImportFileError(
      `Not valid JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
      'invalid_json',
    );
  }
  if (
    typeof raw !== 'object' ||
    raw === null ||
    (raw as { format?: unknown }).format !== EXPORT_FORMAT
  ) {
    throw new InvalidImportFileError('Not a Hort export file', 'hort_invalid');
  }
  const version = (raw as { version?: unknown }).version;
  if (version !== 1)
    throw new InvalidImportFileError(
      `Unsupported export version ${String(version)}`,
      'hort_version',
    );
  const parsed = exportV1Schema.safeParse(raw);
  if (!parsed.success) {
    throw new InvalidImportFileError(
      `Invalid Hort export: ${parsed.error.issues[0]?.message ?? 'unknown error'}`,
      'hort_invalid',
    );
  }
  return parsed.data;
}
