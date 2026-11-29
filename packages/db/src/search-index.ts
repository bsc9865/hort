import type { Db } from './client.js';

const TRIGGERS = [
  'bookmarks_fts_insert',
  'bookmarks_fts_update',
  'bookmarks_fts_delete',
  'bookmarks_fts_tag_link_insert',
  'bookmarks_fts_tag_link_delete',
  'bookmarks_fts_tag_rename',
  'bookmarks_fts_snapshot_insert',
  'bookmarks_fts_snapshot_delete',
  /** Text of uploaded PDFs (migration 0032, ADR 0067). */
  'bookmarks_fts_file_text',
] as const;

/** Refills the full-text index from the bookmarks table (fast: ~10k rows per 100 ms). */
export function rebuildSearchIndex(db: Db): void {
  db.$client.exec(`
    DELETE FROM bookmarks_fts;
    INSERT INTO bookmarks_fts (rowid, title, tags, url, description, note, content)
    SELECT b.rowid, b.title,
      coalesce((SELECT group_concat(t.name, ' , ') FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id), ''),
      b.url, b.description, b.note,
      coalesce(
        (SELECT substr(s.text, 1, 200000) FROM snapshots s WHERE s.bookmark_id = b.id AND s.kind = 'html'),
        substr(b.file_text, 1, 200000),
        ''
      )
    FROM bookmarks b;
  `);
}

export interface SearchIndexStatus {
  triggersPresent: boolean;
  rebuilt: boolean;
}

/**
 * Startup safety net: verifies the sync triggers exist and the index has one row per
 * bookmark; rebuilds the index if it drifted (e.g. after a table-rebuild migration).
 */
export function ensureSearchIndex(db: Db): SearchIndexStatus {
  const sqlite = db.$client;
  const triggers = new Set(
    (
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all() as {
        name: string;
      }[]
    ).map((row) => row.name),
  );
  const count = (table: string) =>
    (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  const drifted = count('bookmarks') !== count('bookmarks_fts');
  if (drifted) rebuildSearchIndex(db);
  return { triggersPresent: TRIGGERS.every((name) => triggers.has(name)), rebuilt: drifted };
}
