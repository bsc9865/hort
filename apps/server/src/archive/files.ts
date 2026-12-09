import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';

export interface StoredFile {
  /** Path relative to the archive directory, e.g. "3f/3fa1….html". */
  file: string;
  contentHash: string;
  size: number;
}

/**
 * Snapshot files in DATA_DIR/archive, named by SHA-256 of the content: identical snapshots
 * share a file, and a file never changes once written.
 */
export class ArchiveFiles {
  constructor(readonly root: string) {}

  private incomingPath(bookmarkId: string): string {
    if (!/^[\w-]{1,64}$/.test(bookmarkId)) throw new Error('Invalid bookmark id');
    return join(this.root, '.incoming', `${bookmarkId}.html`);
  }

  /**
   * A page as the person's browser showed it (pages behind a login, ADR 0095), waiting for the
   * next capture of that bookmark. Left over files are removed by `sweep` after an hour.
   */
  putIncoming(bookmarkId: string, html: string): void {
    const path = this.incomingPath(bookmarkId);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, html);
  }

  /** The waiting page of a bookmark, removed once taken; null when there is none. */
  takeIncoming(bookmarkId: string): string | null {
    const path = this.incomingPath(bookmarkId);
    if (!existsSync(path)) return null;
    const html = readFileSync(path, 'utf8');
    rmSync(path, { force: true });
    return html;
  }

  write(data: Buffer, extension: string): StoredFile {
    const contentHash = createHash('sha256').update(data).digest('hex');
    const file = `${contentHash.slice(0, 2)}/${contentHash}.${extension}`;
    const path = this.path(file);
    // An existing file already has exactly this content.
    if (!existsSync(path)) {
      mkdirSync(dirname(path), { recursive: true });
      const temp = `${path}.${String(process.pid)}.tmp`;
      writeFileSync(temp, data);
      renameSync(temp, path); // atomic: readers never see partial files
    }
    return { file, contentHash, size: data.length };
  }

  path(file: string): string {
    const full = join(this.root, file);
    // Stored paths come from `write`; refuse anything that would leave the directory.
    if (relative(this.root, full).startsWith('..')) throw new Error('Invalid archive path');
    return full;
  }

  /**
   * Deletes files no snapshot refers to. Files younger than `minAgeMs` stay: a capture may
   * have written them and not yet recorded the row. Returns the number of deleted files.
   */
  sweep(referenced: Set<string>, minAgeMs = 60 * 60 * 1000, now = Date.now()): number {
    let deleted = 0;
    let folders: string[];
    try {
      folders = readdirSync(this.root);
    } catch {
      return 0; // Nothing archived yet.
    }
    for (const folder of folders) {
      const dir = join(this.root, folder);
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        continue; // Not a directory.
      }
      for (const name of names) {
        const file = `${folder}/${name}`;
        if (referenced.has(file)) continue;
        const path = join(dir, name);
        if (now - statSync(path).mtimeMs < minAgeMs) continue;
        rmSync(path, { force: true });
        deleted += 1;
      }
    }
    return deleted;
  }
}
