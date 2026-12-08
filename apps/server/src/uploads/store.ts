import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { isNotNull, bookmarks, type Db } from '@hort/db';
import { EPUB_MIME, isEpub } from './epub-text.js';

/**
 * Uploaded files (ADR 0060) under DATA_DIR/uploads, content-addressed like assets but served
 * only to the owner of a bookmark that references them.
 */
export class UploadStore {
  constructor(readonly dir: string) {}

  path(id: string): string {
    return join(this.dir, id.slice(0, 2), id);
  }

  has(id: string): boolean {
    return /^[0-9a-f]{64}$/.test(id) && existsSync(this.path(id));
  }

  save(data: Buffer): string {
    const id = createHash('sha256').update(data).digest('hex');
    const file = this.path(id);
    if (!existsSync(file)) {
      mkdirSync(join(this.dir, id.slice(0, 2)), { recursive: true });
      const temp = `${file}.${String(process.pid)}.tmp`;
      writeFileSync(temp, data, { mode: 0o600 });
      renameSync(temp, file);
    }
    return id;
  }

  /** Every stored file id (for backups and cleanup). */
  list(): string[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir).flatMap((shard) =>
      /^[0-9a-f]{2}$/.test(shard)
        ? readdirSync(join(this.dir, shard)).filter((name) => /^[0-9a-f]{64}$/.test(name))
        : [],
    );
  }

  /** Removes files no bookmark references any more (also not in the trash). */
  sweep(db: Db): number {
    const used = new Set(
      db
        .select({ id: bookmarks.fileId })
        .from(bookmarks)
        .where(isNotNull(bookmarks.fileId))
        .all()
        .map((row) => row.id),
    );
    let removed = 0;
    // Fresh files may belong to an upload whose bookmark is being written right now.
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const id of this.list()) {
      if (used.has(id) || statSync(this.path(id)).mtimeMs > cutoff) continue;
      rmSync(this.path(id), { force: true });
      removed += 1;
    }
    return removed;
  }
}

/** File types shown in the browser; everything else is a download (ADR 0060). */
const INLINE_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'text/plain',
]);

export function showsInline(mimeType: string): boolean {
  return INLINE_TYPES.has(mimeType);
}

/** The bookmark type for an upload: images and PDFs by their bytes, everything else a file. */
export function uploadKind(
  data: Buffer,
  imageType: string | null,
): {
  type: 'image' | 'pdf' | 'file';
  mimeType: string | null;
} {
  if (imageType && imageType !== 'image/svg+xml' && imageType !== 'image/x-icon') {
    return { type: 'image', mimeType: imageType };
  }
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { type: 'pdf', mimeType: 'application/pdf' };
  }
  // E-books stay files, but with their type known: their text becomes searchable.
  if (isEpub(data)) return { type: 'file', mimeType: EPUB_MIME };
  return { type: 'file', mimeType: null };
}
