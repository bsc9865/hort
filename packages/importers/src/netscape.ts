import { httpUrlSchema } from '@hort/shared';
import { Parser } from 'htmlparser2';

/** One bookmark as read from an export file, before it touches the database. */
export interface ImportedBookmark {
  url: string;
  title: string;
  description: string;
  note: string;
  tags: string[];
  addedAt: Date | null;
  /** Enclosing folder names from the top, e.g. ["Work", "Tools"]. */
  folderPath: string[];
  /** Embedded favicon as data: URL (Firefox/Chrome exports), if present and small. */
  iconDataUrl: string | null;
  /** Read state from read-later services (null: the default, unread). */
  readState: 'unread' | 'reading' | 'read' | null;
  /** Favorite / starred in the source service. */
  pinned: boolean;
}

export interface SkippedEntry {
  reason: 'unsupported_scheme' | 'invalid_url' | 'no_url';
  title: string;
}

export interface ParsedImport {
  bookmarks: ImportedBookmark[];
  /** Every folder path in file order, including empty folders. */
  folders: string[][];
  skipped: SkippedEntry[];
}

export class InvalidImportFileError extends Error {
  constructor(message = 'Not a Netscape bookmarks file') {
    super(message);
    this.name = 'InvalidImportFileError';
  }
}

export const TITLE_MAX = 500;
export const DESCRIPTION_MAX = 2000;
export const NOTE_MAX = 100_000;
const TAG_MAX = 100;
export const FOLDER_MAX = 200;
const ICON_MAX_CHARS = 90_000; // ≈ 64 KB decoded

export function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max) : text;
}

/** Comma-separated tags (Pinboard, Raindrop, Bookmark Ninja); names may contain spaces. */
export function parseTags(value: string | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of (value ?? '').split(',')) {
    const tag = clip(part, TAG_MAX);
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      result.push(tag);
    }
  }
  return result;
}

/** ADD_DATE is Unix seconds in most exports, milliseconds or microseconds in some tools. */
export function parseTimestamp(value: string | undefined): Date | null {
  if (!value || !/^\d+$/.test(value.trim())) return null;
  let n = Number(value);
  if (n > 1e14)
    n = n / 1000; // microseconds → milliseconds
  else if (n < 1e11) n = n * 1000; // seconds → milliseconds
  const date = new Date(n);
  // Reject nonsense dates (before 1990 or in the far future).
  return n >= Date.UTC(1990, 0, 1) && n <= Date.now() + 366 * 24 * 3600 * 1000 ? date : null;
}

function iconDataUrl(value: string | undefined): string | null {
  if (!value || value.length > ICON_MAX_CHARS) return null;
  return /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(value) ? value : null;
}

/**
 * Parses the Netscape bookmark file format used by all browsers and most bookmark services.
 * Lenient like a browser: unclosed <DT>/<p>, any letter case, entities decoded.
 */
export function parseNetscapeBookmarks(html: string): ParsedImport {
  const looksLikeBookmarks = /<dl[\s>]/i.test(html) && /<(a|h3)[\s>]/i.test(html);
  if (!looksLikeBookmarks) throw new InvalidImportFileError();

  const bookmarks: ImportedBookmark[] = [];
  const folders: string[][] = [];
  const skipped: SkippedEntry[] = [];

  /** Folder names of the currently open <DL> levels (null for the root list). */
  const stack: (string | null)[] = [];
  let pendingFolder: string | null = null;
  let text = '';
  let mode: 'none' | 'folder' | 'link' | 'description' = 'none';
  let link: { attrs: Record<string, string> } | null = null;
  let last: ImportedBookmark | null = null;

  const path = () => stack.filter((name): name is string => name !== null);

  const finishDescription = () => {
    if (mode === 'description' && last && !last.description) {
      last.description = clip(text, DESCRIPTION_MAX);
    }
    if (mode === 'description') mode = 'none';
  };

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (name === 'dt' || name === 'dl') finishDescription();
        if (name === 'h3') {
          mode = 'folder';
          text = '';
          last = null; // a <DD> after a folder describes the folder, not the previous link
        } else if (name === 'a') {
          mode = 'link';
          text = '';
          link = { attrs };
        } else if (name === 'dd') {
          mode = 'description';
          text = '';
        } else if (name === 'dl') {
          stack.push(pendingFolder);
          if (pendingFolder !== null) folders.push(path());
          pendingFolder = null;
        }
      },
      ontext(chunk) {
        if (mode !== 'none') text += chunk;
      },
      onclosetag(name) {
        if (name === 'h3' && mode === 'folder') {
          pendingFolder = clip(text, FOLDER_MAX) || 'Untitled';
          mode = 'none';
        } else if (name === 'a' && mode === 'link' && link) {
          const { attrs } = link;
          const title = clip(text, TITLE_MAX);
          const href = (attrs.href ?? '').trim();
          const parsed = httpUrlSchema.safeParse(href);
          if (!parsed.success) {
            skipped.push({
              reason:
                /^[a-z][a-z0-9+.-]*:/i.test(href) && !/^https?:/i.test(href)
                  ? 'unsupported_scheme'
                  : 'invalid_url',
              title,
            });
            last = null;
          } else {
            last = {
              url: parsed.data,
              title,
              description: '',
              note: (attrs.notes ?? '').trim().slice(0, NOTE_MAX),
              tags: parseTags(attrs.tags),
              addedAt: parseTimestamp(attrs.add_date),
              folderPath: path(),
              iconDataUrl: iconDataUrl(attrs.icon),
              readState: null,
              pinned: false,
            };
            bookmarks.push(last);
          }
          link = null;
          mode = 'none';
        } else if (name === 'dl') {
          finishDescription();
          stack.pop();
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();
  finishDescription();

  if (bookmarks.length === 0 && folders.length === 0 && skipped.length === 0) {
    throw new InvalidImportFileError('The file contains no bookmarks');
  }
  return { bookmarks, folders, skipped };
}
