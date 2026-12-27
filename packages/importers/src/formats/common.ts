import { httpUrlSchema } from '@hort/shared';
import {
  clip,
  DESCRIPTION_MAX,
  FOLDER_MAX,
  InvalidImportFileError,
  NOTE_MAX,
  parseTags,
  TITLE_MAX,
  type ImportedBookmark,
  type ParsedImport,
  type SkippedEntry,
} from '../netscape.js';

/** Fields a format parser has found; everything is optional and cleaned up here. */
export interface RawEntry {
  url: string | null | undefined;
  title?: string | null | undefined;
  description?: string | null | undefined;
  note?: string | null | undefined;
  tags?: string[] | undefined;
  addedAt?: Date | null | undefined;
  folderPath?: string[] | undefined;
  readState?: ImportedBookmark['readState'] | undefined;
  pinned?: boolean | undefined;
}

const MAX_FOLDER_DEPTH = 20;

/** Collects entries of one file: validates URLs, clips lengths, records skipped entries. */
export class ImportBuilder {
  private readonly bookmarks: ImportedBookmark[] = [];
  private readonly folders: string[][] = [];
  private readonly folderKeys = new Set<string>();
  private readonly skipped: SkippedEntry[] = [];

  add(entry: RawEntry): void {
    const title = clip(entry.title ?? '', TITLE_MAX);
    const href = (entry.url ?? '').trim();
    if (href === '') {
      this.skipped.push({ reason: 'no_url', title });
      return;
    }
    const parsed = httpUrlSchema.safeParse(href);
    if (!parsed.success) {
      this.skipped.push({
        reason:
          /^[a-z][a-z0-9+.-]*:/i.test(href) && !/^https?:/i.test(href)
            ? 'unsupported_scheme'
            : 'invalid_url',
        title,
      });
      return;
    }
    const folderPath = (entry.folderPath ?? [])
      .map((name) => clip(name, FOLDER_MAX))
      .filter((name) => name !== '')
      .slice(0, MAX_FOLDER_DEPTH);
    this.folder(folderPath);
    this.bookmarks.push({
      url: parsed.data,
      title,
      description: clip(entry.description ?? '', DESCRIPTION_MAX),
      note: (entry.note ?? '').trim().slice(0, NOTE_MAX),
      // parseTags trims, clips and drops case-insensitive duplicates.
      tags: parseTags((entry.tags ?? []).map((tag) => tag.replace(/,/g, ' ')).join(',')),
      addedAt: validDate(entry.addedAt ?? null),
      folderPath,
      iconDataUrl: null,
      readState: entry.readState ?? null,
      pinned: entry.pinned ?? false,
    });
  }

  /** Registers a folder (also an empty one) so it becomes a collection. */
  folder(path: string[]): void {
    if (path.length === 0) return;
    const key = path.join('\u0000');
    if (this.folderKeys.has(key)) return;
    this.folderKeys.add(key);
    this.folders.push(path);
  }

  result(): ParsedImport {
    if (this.bookmarks.length === 0 && this.skipped.length === 0) {
      throw new InvalidImportFileError('The file contains no bookmarks', 'no_bookmarks');
    }
    return { bookmarks: this.bookmarks, folders: this.folders, skipped: this.skipped };
  }
}

/** Dates before 1990 or more than a year ahead are treated as unknown. */
export function validDate(date: Date | null): Date | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  const n = date.getTime();
  return n >= Date.UTC(1990, 0, 1) && n <= Date.now() + 366 * 24 * 3600 * 1000 ? date : null;
}

/** ISO 8601 strings or Unix seconds/milliseconds. */
export function parseDate(value: unknown): Date | null {
  if (typeof value === 'number') return validDate(new Date(value < 1e11 ? value * 1000 : value));
  if (typeof value !== 'string' || value.trim() === '') return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return parseDate(Number(text));
  return validDate(new Date(text));
}

/** Notes plus quoted highlights as Markdown (highlights cannot be anchored without an archive). */
export function noteWithHighlights(note: string, highlights: string[], heading: string): string {
  const quotes = highlights
    .map((text) => text.trim())
    .filter((text) => text !== '')
    .map((text) =>
      text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n'),
    );
  if (quotes.length === 0) return note.trim();
  return [note.trim(), `## ${heading}`, ...quotes].filter((part) => part !== '').join('\n\n');
}
