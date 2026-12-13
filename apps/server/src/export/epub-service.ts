import { readFileSync } from 'node:fs';
import {
  and,
  archives,
  bookmarkCollections,
  bookmarks,
  eq,
  inArray,
  ne,
  snapshots,
  type DbExecutor,
} from '@hort/db';
import type { ArchiveFiles } from '../archive/files.js';
import { parseReaderDocument, sanitizeArticle } from '../archive/sanitize.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { buildEpub, type EpubChapter } from './epub.js';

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

export interface CollectionBook {
  book: Buffer;
  fileName: string;
  /** Chapters in the book. */
  articles: number;
  /** Bookmarks of the collection (with sub-collections, trash excluded). */
  bookmarks: number;
}

/**
 * A collection with its sub-collections as one book, newest first (ADR 0096); `null` when the
 * collection is not the user's or none of its bookmarks has a reader view.
 */
export function collectionBook(
  db: DbExecutor,
  files: ArchiveFiles,
  user: { id: string; locale: string },
  collectionId: string,
): CollectionBook | null {
  const tree = loadCollectionTree(db, user.id);
  const node = tree.ordered().find((item) => item.id === collectionId);
  if (!node) return null;
  const ids = db
    .selectDistinct({ id: bookmarks.id, createdAt: bookmarks.createdAt })
    .from(bookmarkCollections)
    .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
    .where(
      and(
        inArray(bookmarkCollections.collectionId, tree.descendants(node.id)),
        ne(bookmarks.status, 'trashed'),
      ),
    )
    .all()
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((row) => row.id);
  const chapters = readerChapters(db, files, user.id, ids).slice(0, EPUB_CHAPTERS_MAX);
  if (chapters.length === 0) return null;
  return {
    book: buildEpub({ title: node.path, lang: user.locale, chapters }),
    fileName: epubFileName(node.name),
    articles: chapters.length,
    bookmarks: ids.length,
  };
}
