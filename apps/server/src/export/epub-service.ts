import { readFileSync } from 'node:fs';
import { and, archives, bookmarks, eq, inArray, snapshots, type DbExecutor } from '@hort/db';
import type { ArchiveFiles } from '../archive/files.js';
import { parseReaderDocument, sanitizeArticle } from '../archive/sanitize.js';
import type { EpubChapter } from './epub.js';

/** Most articles in one book (a collection export). */
export const EPUB_CHAPTERS_MAX = 300;

/** The reader views of these bookmarks as chapters (in the given order); others are skipped. */
export function readerChapters(
  db: DbExecutor,
  files: ArchiveFiles,
  userId: string,
  bookmarkIds: string[],
): EpubChapter[] {
  if (bookmarkIds.length === 0) return [];
  const rows = db
    .select({
      id: bookmarks.id,
      url: bookmarks.url,
      title: bookmarks.title,
      file: snapshots.file,
      archivedTitle: archives.title,
    })
    .from(bookmarks)
    .innerJoin(
      snapshots,
      and(eq(snapshots.bookmarkId, bookmarks.id), eq(snapshots.kind, 'readable')),
    )
    .leftJoin(archives, eq(archives.bookmarkId, bookmarks.id))
    .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.id, bookmarkIds)))
    .all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const chapters: EpubChapter[] = [];
  for (const id of bookmarkIds) {
    const row = byId.get(id);
    if (!row) continue;
    let stored: string;
    try {
      stored = readFileSync(files.path(row.file), 'utf8');
    } catch {
      continue; // The file went missing: the article is left out.
    }
    const parsed = parseReaderDocument(stored);
    chapters.push({
      // The bookmark's own name first: page titles are often just "Home".
      title: row.title !== '' ? row.title : (row.archivedTitle ?? row.url),
      url: row.url,
      byline: parsed.byline,
      html: sanitizeArticle(parsed.body),
    });
  }
  return chapters;
}

/** A file name from a title: letters, digits and dashes. */
export function epubFileName(title: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'hort'}.epub`;
}
