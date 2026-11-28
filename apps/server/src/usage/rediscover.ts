import { bookmarks, inArray, type Db } from '@hort/db';
import { REDISCOVER_RANDOM_COUNT, type Rediscover } from '@hort/shared';
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What to look at again (ADR 0051): due and upcoming reminders, bookmarks saved on this day in
 * earlier years (in the person's time zone), a random pick, and the week in numbers.
 */
export function rediscover(
  db: Db,
  userId: string,
  utcOffset: number,
  now = Date.now(),
): Rediscover {
  const client = db.$client;
  const ids = (query: string, params: unknown[]) =>
    (client.prepare(query).all(...params) as { id: string }[]).map((row) => row.id);
  const live = "b.user_id = ? AND b.status <> 'trashed'";

  const due = ids(
    `SELECT id FROM bookmarks b WHERE ${live} AND b.remind_at <= ? ORDER BY b.remind_at, b.id LIMIT 50`,
    [userId, now],
  );
  const upcoming = ids(
    `SELECT id FROM bookmarks b WHERE ${live} AND b.remind_at > ? AND b.remind_at <= ?
     ORDER BY b.remind_at, b.id LIMIT 20`,
    [userId, now, now + 7 * DAY_MS],
  );
  // Local calendar day: shift the UTC timestamps by the offset before comparing.
  const shift = `'${String(utcOffset)} minutes'`;
  const local = new Date(now + utcOffset * 60_000);
  const monthDay = local.toISOString().slice(5, 10);
  const year = local.toISOString().slice(0, 4);
  const onThisDay = ids(
    `SELECT id FROM bookmarks b WHERE ${live}
       AND strftime('%m-%d', b.created_at / 1000, 'unixepoch', ${shift}) = ?
       AND strftime('%Y', b.created_at / 1000, 'unixepoch', ${shift}) < ?
     ORDER BY b.created_at DESC LIMIT 20`,
    [userId, monthDay, year],
  );
  const changed = ids(
    `SELECT b.id AS id FROM bookmarks b JOIN page_watches w ON w.bookmark_id = b.id
     WHERE ${live} AND w.changed_at IS NOT NULL AND (w.seen_at IS NULL OR w.seen_at < w.changed_at)
     ORDER BY w.changed_at DESC LIMIT 20`,
    [userId],
  );
  const random = ids(`SELECT id FROM bookmarks b WHERE ${live} ORDER BY random() LIMIT ?`, [
    userId,
    REDISCOVER_RANDOM_COUNT,
  ]);
  const count = (where: string, params: unknown[]) =>
    (
      client
        .prepare(`SELECT count(*) AS n FROM bookmarks b WHERE ${live} AND ${where}`)
        .get(userId, ...params) as { n: number }
    ).n;
  const weekAgo = now - 7 * DAY_MS;

  const all = [...new Set([...due, ...upcoming, ...onThisDay, ...changed, ...random])];
  const rows = new Map(
    (all.length > 0 ? db.select().from(bookmarks).where(inArray(bookmarks.id, all)).all() : []).map(
      (row) => [row.id, row],
    ),
  );
  const relations = loadRelations(db, userId, all);
  const api = (list: string[]) =>
    list.flatMap((id) => {
      const row = rows.get(id);
      return row ? [toApiBookmark(row, relations.get(id))] : [];
    });
  return {
    due: api(due),
    upcoming: api(upcoming),
    onThisDay: api(onThisDay),
    changed: api(changed),
    random: api(random),
    week: {
      saved: count('b.created_at >= ?', [weekAgo]),
      opened: count('b.last_opened_at >= ?', [weekAgo]),
    },
  };
}
