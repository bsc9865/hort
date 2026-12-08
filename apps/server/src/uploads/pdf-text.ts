import { readFile } from 'node:fs/promises';
import { bookmarks, embeddings, eq, sql, type Db } from '@hort/db';
import { defineJob, enqueueJob, PermanentJobError } from '@hort/jobs';
import { extractText } from 'unpdf';
import { z } from 'zod';
import type { Logger } from '../logger.js';
import { EPUB_MIME, epubText } from './epub-text.js';
import type { UploadStore } from './store.js';

export const EXTRACT_PDF_TEXT = 'extract-pdf-text';
/** Characters kept per PDF (the full-text index reads the first 200,000). */
const TEXT_MAX = 1_000_000;

/** Plain text of a PDF (all pages), whitespace collapsed; empty for scans without text. */
export async function pdfText(data: Buffer): Promise<string> {
  const { text } = await extractText(new Uint8Array(data), { mergePages: true });
  return text.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
}

export function enqueuePdfText(db: Db, bookmarkId: string): void {
  enqueueJob(
    db,
    EXTRACT_PDF_TEXT,
    { bookmarkId },
    { dedupeKey: `${EXTRACT_PDF_TEXT}:${bookmarkId}`, maxAttempts: 2, priority: -1 },
  );
}

/** Extracts the text of an uploaded PDF or EPUB for search (ADR 0067). */
export function pdfTextJob(deps: { db: Db; uploads: UploadStore; logger: Logger }) {
  return defineJob({
    type: EXTRACT_PDF_TEXT,
    payload: z.object({ bookmarkId: z.string() }),
    timeoutMs: 120_000,
    async handler({ bookmarkId }) {
      const row = deps.db.select().from(bookmarks).where(eq(bookmarks.id, bookmarkId)).get();
      if (!row?.fileId || !deps.uploads.has(row.fileId)) return;
      const epub = row.type === 'file' && row.fileMime === EPUB_MIME;
      if (row.type !== 'pdf' && !epub) return;
      let text: string;
      try {
        const data = await readFile(deps.uploads.path(row.fileId));
        text = epub ? epubText(data) : await pdfText(data);
      } catch (error) {
        // A broken or encrypted file stays unsearchable; retrying does not help.
        throw new PermanentJobError(error instanceof Error ? error.message : String(error), {
          cause: error,
        });
      }
      deps.db
        .update(bookmarks)
        // Not an edit: keeps the list order (the semantic index notices the text itself).
        .set({ fileText: text, updatedAt: sql`${bookmarks.updatedAt}` })
        .where(eq(bookmarks.id, bookmarkId))
        .run();
      // The semantic index embeds it again with the text.
      deps.db.delete(embeddings).where(eq(embeddings.bookmarkId, bookmarkId)).run();
    },
  });
}
