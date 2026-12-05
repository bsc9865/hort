import { SYNC_RETENTION_DAYS } from '@hort/shared';
import type { Db } from './client.js';

/**
 * The change feed's triggers (migration 0036, ADR 0086). A migration that rebuilds one of the
 * tracked tables drops its triggers; the startup check reports that instead of letting clients
 * silently miss changes.
 */
export const CHANGE_LOG_TRIGGERS = [
  'change_log_bookmarks_insert',
  'change_log_bookmarks_update',
  'change_log_bookmarks_delete',
  'change_log_tags_insert',
  'change_log_tags_update',
  'change_log_tags_delete',
  'change_log_collections_insert',
  'change_log_collections_update',
  'change_log_collections_delete',
  'change_log_dashboard_tabs_insert',
  'change_log_dashboard_tabs_update',
  'change_log_dashboard_tabs_delete',
  'change_log_dashboard_groups_insert',
  'change_log_dashboard_groups_update',
  'change_log_dashboard_groups_delete',
  'change_log_dashboard_items_insert',
  'change_log_dashboard_items_update',
  'change_log_dashboard_items_delete',
  'change_log_bookmark_tags_insert_bookmark',
  'change_log_bookmark_tags_update_bookmark',
  'change_log_bookmark_tags_delete_bookmark',
  'change_log_bookmark_collections_insert_bookmark',
  'change_log_bookmark_collections_update_bookmark',
  'change_log_bookmark_collections_delete_bookmark',
  'change_log_dashboard_items_insert_bookmark',
  'change_log_dashboard_items_update_bookmark',
  'change_log_dashboard_items_delete_bookmark',
  'change_log_tag_suggestions_insert_bookmark',
  'change_log_tag_suggestions_update_bookmark',
  'change_log_tag_suggestions_delete_bookmark',
  'change_log_link_checks_insert_bookmark',
  'change_log_link_checks_update_bookmark',
  'change_log_link_checks_delete_bookmark',
  'change_log_archives_insert_bookmark',
  'change_log_archives_update_bookmark',
  'change_log_archives_delete_bookmark',
  'change_log_reading_progress_insert_bookmark',
  'change_log_reading_progress_update_bookmark',
  'change_log_reading_progress_delete_bookmark',
  'change_log_page_watches_insert_bookmark',
  'change_log_page_watches_update_bookmark',
  'change_log_page_watches_delete_bookmark',
  'change_log_summaries_insert_bookmark',
  'change_log_summaries_update_bookmark',
  'change_log_summaries_delete_bookmark',
] as const;

const TABLE_OF = {
  bookmark: 'bookmarks',
  tag: 'tags',
  collection: 'collections',
  dashboardTab: 'dashboard_tabs',
  dashboardGroup: 'dashboard_groups',
  dashboardItem: 'dashboard_items',
} as const;

const PRUNED_KEY = 'syncPrunedThrough';
const DAY_MS = 24 * 60 * 60 * 1000;

export function changeLogTriggersPresent(db: Db): boolean {
  const names = new Set(
    (
      db.$client.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all() as {
        name: string;
      }[]
    ).map((row) => row.name),
  );
  return CHANGE_LOG_TRIGGERS.every((name) => names.has(name));
}

/** Feed positions up to this one may have lost deletions: a client behind it loads everything. */
export function syncPrunedThrough(db: Db): number {
  const row = db.$client
    .prepare('SELECT value FROM instance_settings WHERE key = ?')
    .get(PRUNED_KEY) as { value: string } | undefined;
  return row ? Number(JSON.parse(row.value)) : 0;
}

/**
 * Forgets deletions older than the retention period. Rows of things that still exist stay (one
 * per thing), so a client starting from 0 always gets everything.
 */
export function pruneChangeLog(db: Db, now = new Date()): number {
  const cutoff = now.getTime() - SYNC_RETENTION_DAYS * DAY_MS;
  const sqlite = db.$client;
  let removed = 0;
  let highest = 0;
  const prune = sqlite.transaction(() => {
    for (const [entity, table] of Object.entries(TABLE_OF)) {
      const rows = sqlite
        .prepare(
          `DELETE FROM change_log WHERE entity = ? AND changed_at < ?
           AND NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.id = change_log.entity_id)
           RETURNING seq`,
        )
        .all(entity, cutoff) as { seq: number }[];
      removed += rows.length;
      for (const row of rows) highest = Math.max(highest, row.seq);
    }
    if (highest > syncPrunedThrough(db)) {
      sqlite
        .prepare(
          `INSERT INTO instance_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        )
        .run(PRUNED_KEY, JSON.stringify(highest), now.getTime());
    }
  });
  prune();
  return removed;
}
