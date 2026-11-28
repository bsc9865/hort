import {
  bookmarks,
  eq,
  inArray,
  instanceSettings,
  usageDismissals,
  type Db,
  type UserRow,
} from '@hort/db';
import {
  CATALOG_SUGGESTIONS_MAX,
  COCKPIT_SUGGEST_DAYS,
  COCKPIT_SUGGEST_MIN_OPENS,
  COCKPIT_SUGGESTIONS_MAX,
  parseUserSettings,
  type UsageSuggestionKind,
  type UsageSuggestions,
} from '@hort/shared';
import { z } from 'zod';
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;

/** When openings started to be counted on this instance (set by migration 0023). */
export function usageTrackingSince(db: Db): number {
  const value = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, 'usageTrackingSince'))
    .get()?.value;
  const parsed = z.coerce.number().int().positive().safeParse(value);
  // Unknown: assume counting starts now (nothing is "unused" yet).
  return parsed.success ? parsed.data : Date.now();
}

function ids(db: Db, query: string, params: unknown[]): string[] {
  return (db.$client.prepare(query).all(...params) as { id: string }[]).map((row) => row.id);
}

/**
 * Often used bookmarks not in the cockpit, and long unused ones that could go to the catalog
 * (ADR 0050). "Unused" counts from the last opening, the last edit, saving, or when counting
 * started – whichever is latest – so nothing is called unused that Hort could not observe.
 * Pinned and cockpit bookmarks are never suggested for the catalog; dismissed ones never again.
 */
export function usageSuggestions(db: Db, user: UserRow, now = Date.now()): UsageSuggestions {
  const settings = parseUserSettings(user.settings);
  const months = settings.catalogSuggestMonths;
  const notDismissed = (kind: UsageSuggestionKind) =>
    `NOT EXISTS (SELECT 1 FROM usage_dismissals d WHERE d.bookmark_id = b.id AND d.kind = '${kind}')`;
  const notInCockpit = 'NOT EXISTS (SELECT 1 FROM dashboard_items di WHERE di.bookmark_id = b.id)';

  const cockpitIds = ids(
    db,
    `SELECT b.id AS id FROM bookmarks b
     WHERE b.user_id = ? AND b.status <> 'trashed' AND b.type = 'link' AND b.open_count >= ?
       AND b.last_opened_at >= ? AND ${notInCockpit} AND ${notDismissed('cockpit')}
     ORDER BY b.open_count DESC, b.last_opened_at DESC LIMIT ?`,
    [
      user.id,
      COCKPIT_SUGGEST_MIN_OPENS,
      now - COCKPIT_SUGGEST_DAYS * DAY_MS,
      COCKPIT_SUGGESTIONS_MAX,
    ],
  );

  let catalogIds: string[] = [];
  let catalogTotal = 0;
  if (months > 0) {
    const cutoff = now - months * MONTH_MS;
    // An integer from our own table, safe to inline (used in WHERE and ORDER BY alike).
    const since = Math.trunc(usageTrackingSince(db));
    const lastActivity = `max(b.created_at, b.updated_at, coalesce(b.last_opened_at, 0), ${String(since)})`;
    const where = `b.user_id = ? AND b.status = 'active' AND b.pinned = 0 AND ${lastActivity} < ?
       AND ${notInCockpit} AND ${notDismissed('catalog')}`;
    const params = [user.id, cutoff];
    catalogTotal =
      (
        db.$client
          .prepare(`SELECT count(*) AS n FROM bookmarks b WHERE ${where}`)
          .get(...params) as { n: number } | undefined
      )?.n ?? 0;
    catalogIds = ids(
      db,
      `SELECT b.id AS id FROM bookmarks b WHERE ${where} ORDER BY ${lastActivity} ASC, b.id LIMIT ?`,
      [...params, CATALOG_SUGGESTIONS_MAX],
    );
  }

  const all = [...cockpitIds, ...catalogIds];
  const rows = new Map(
    (all.length > 0 ? db.select().from(bookmarks).where(inArray(bookmarks.id, all)).all() : []).map(
      (row) => [row.id, row],
    ),
  );
  const relations = loadRelations(db, user.id, all);
  const api = (list: string[]) =>
    list.flatMap((id) => {
      const row = rows.get(id);
      return row ? [toApiBookmark(row, relations.get(id))] : [];
    });
  return {
    cockpit: api(cockpitIds),
    catalog: api(catalogIds),
    catalogTotal,
    catalogMonths: months,
  };
}

export function dismissUsageSuggestion(db: Db, bookmarkId: string, kind: UsageSuggestionKind) {
  db.insert(usageDismissals).values({ bookmarkId, kind }).onConflictDoNothing().run();
}
