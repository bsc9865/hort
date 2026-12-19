import { and, asc, bookmarks, desc, gt, lt, or, sql, type SQL } from '@hort/db';
import type { BookmarkSort } from '@hort/shared';
import { AppError } from '../errors.js';

interface Order {
  /** The value sorted by; `null` for the id orders (the id is its own key). */
  key: SQL | null;
  direction: 'asc' | 'desc';
}

/**
 * How a library listing is ordered (ADR 0106). Every order ends with the id, so equal keys keep
 * a stable order and a page cursor can say exactly where the previous page stopped.
 */
const ORDERS: Record<BookmarkSort, Order> = {
  // UUIDv7 ids are time-ordered: newest and oldest need no key of their own.
  newest: { key: null, direction: 'desc' },
  oldest: { key: null, direction: 'asc' },
  // Untitled bookmarks sort by their address.
  title: {
    key: sql`lower(coalesce(nullif(${bookmarks.title}, ''), ${bookmarks.normalizedUrl}))`,
    direction: 'asc',
  },
  // The normalized address without its scheme: host first (no "www."), then the path.
  site: {
    key: sql`substr(${bookmarks.normalizedUrl}, instr(${bookmarks.normalizedUrl}, '://') + 3)`,
    direction: 'asc',
  },
  mostOpened: { key: sql`${bookmarks.openCount}`, direction: 'desc' },
  // Never opened goes last.
  lastOpened: { key: sql`coalesce(${bookmarks.lastOpenedAt}, 0)`, direction: 'desc' },
};

export const sortKeyOf = (sort: BookmarkSort): SQL | null => ORDERS[sort].key;

export function orderBy(sort: BookmarkSort): SQL[] {
  const { key, direction } = ORDERS[sort];
  const by = direction === 'asc' ? asc : desc;
  return key ? [by(key), by(bookmarks.id)] : [by(bookmarks.id)];
}

type KeyValue = string | number;

/**
 * The cursor after a row: its id for the id orders (as before ADR 0106, so older clients keep
 * paging), otherwise the sort value and the id.
 */
export function cursorAfter(sort: BookmarkSort, id: string, key: unknown): string {
  if (!ORDERS[sort].key) return id;
  return Buffer.from(JSON.stringify([key, id])).toString('base64url');
}

const invalid = () => new AppError('VALIDATION_FAILED', 'Invalid cursor');

/** Rows after the cursor in the given order. */
export function afterCursor(sort: BookmarkSort, cursor: string | undefined): SQL | undefined {
  if (!cursor) return undefined;
  const { key, direction } = ORDERS[sort];
  const beyond = direction === 'asc' ? gt : lt;
  if (!key) return beyond(bookmarks.id, cursor);
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length !== 2 ||
    !['string', 'number'].includes(typeof parsed[0]) ||
    typeof parsed[1] !== 'string'
  ) {
    throw invalid();
  }
  const [value, id] = parsed as [KeyValue, string];
  const past = direction === 'asc' ? sql`${key} > ${value}` : sql`${key} < ${value}`;
  return or(past, and(sql`${key} = ${value}`, beyond(bookmarks.id, id)));
}
