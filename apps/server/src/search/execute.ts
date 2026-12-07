import {
  asc,
  bookmarks,
  collections,
  eq,
  inArray,
  tags,
  type BookmarkRow,
  type Db,
} from '@hort/db';
import { buildFtsQuery, textScope, type Filter, type ParsedQuery } from '@hort/search';

/** BM25 column weights: title, tags, url, description, note, archived text (ADR 0034). */
const WEIGHTS = '10.0, 6.0, 4.0, 2.0, 1.0, 0.5';
/** Words of archived text around a match in the result excerpt. */
const EXCERPT_TOKENS = 24;
/** Highlighted title and description and the archived-text excerpt of an FTS5 hit. */
const HIGHLIGHTS = `highlight(bookmarks_fts, 0, char(2), char(3)) AS hl_title, highlight(bookmarks_fts, 3, char(2), char(3)) AS hl_description, snippet(bookmarks_fts, 5, char(2), char(3), '…', ${String(EXCERPT_TOKENS)}) AS hl_content`;

export interface SearchHit {
  row: BookmarkRow;
  /** Title/description with \u0002…\u0003 around matches (null without text terms). */
  highlight: { title: string | null; description: string | null; content: string | null } | null;
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
}

const fold = (value: string) => value.normalize('NFKC').toLocaleLowerCase().trim();
const normalizePath = (value: string) =>
  fold(value)
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' / ');

/** Escapes LIKE wildcards in a user value (used with ESCAPE '\'). */
const likeEscape = (value: string) => value.replace(/[\\%_]/g, '\\$&');

/** Tag ids whose name matches case-insensitively (Unicode-aware, done in JS), with descendants. */
function tagIds(db: Db, userId: string, name: string): string[] {
  const wanted = fold(name);
  const rows = db
    .select({ id: tags.id, name: tags.name, parentId: tags.parentId })
    .from(tags)
    .where(eq(tags.userId, userId))
    .all();
  // A tag includes its child tags (hierarchical tags, ADR 0036).
  const result = new Set<string>();
  const add = (id: string) => {
    if (result.has(id)) return;
    result.add(id);
    for (const child of rows.filter((row) => row.parentId === id)) add(child.id);
  };
  for (const row of rows) if (fold(row.name) === wanted) add(row.id);
  return [...result];
}

/** Collections matching a name or path ("Firma / Tools"), including all descendants. */
function collectionIds(db: Db, userId: string, value: string): string[] {
  const rows = db
    .select({ id: collections.id, parentId: collections.parentId, name: collections.name })
    .from(collections)
    .where(eq(collections.userId, userId))
    .orderBy(asc(collections.id))
    .all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const pathOf = (id: string, depth = 0): string => {
    const row = byId.get(id);
    if (!row) return '';
    return row.parentId && depth < 50
      ? `${pathOf(row.parentId, depth + 1)} / ${row.name}`
      : row.name;
  };
  const wanted = normalizePath(value);
  const roots = rows.filter(
    (row) => fold(row.name) === wanted || normalizePath(pathOf(row.id)) === wanted,
  );
  const result = new Set<string>();
  const add = (id: string) => {
    if (result.has(id)) return;
    result.add(id);
    for (const child of rows.filter((row) => row.parentId === id)) add(child.id);
  };
  for (const root of roots) add(root.id);
  return [...result];
}

const placeholders = (values: unknown[]) => values.map(() => '?').join(', ');

/**
 * Runs a parsed query for one user: FTS5 MATCH for text (ranked by BM25), SQL conditions for
 * operators. All user values are bound parameters; ids for tag:/in: are resolved first.
 */
/** Words shorter than this only match as word beginnings (a substring of 1–2 letters is noise). */
const INFIX_MIN = 3;

/**
 * Words that may also match inside a word (ADR 0091): "funk" finds "Amateurfunk". Only when
 * every term is a positive word of at least three letters and the search is not limited to
 * the archived text; otherwise null.
 */
function infixWords(query: ParsedQuery): string[] | null {
  if (textScope(query) === 'archive' || query.terms.length === 0) return null;
  const ok = query.terms.every(
    (term) =>
      term.kind === 'word' &&
      !term.negated &&
      Array.from(new Intl.Segmenter().segment(term.value)).length >= INFIX_MIN,
  );
  return ok ? query.terms.map((term) => term.value) : null;
}

/** One word inside the title, description, address or a tag name (ASCII case-insensitive). */
const INFIX_CONDITION =
  "(b.title LIKE ? ESCAPE '\\' OR b.description LIKE ? ESCAPE '\\' OR b.url LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id AND t.name LIKE ? ESCAPE '\\'))";

/** FROM/WHERE of a search with its parameters, shared by ranked search and rule matching. */
function buildSearch(db: Db, userId: string, query: ParsedQuery, onlyIds?: string[]) {
  const { match, negatedOnly } = buildFtsQuery(query.terms, textScope(query));
  const infix = match ? infixWords(query) : null;
  const where: string[] = ['b.user_id = ?'];
  const params: unknown[] = [userId];
  if (onlyIds) {
    where.push(onlyIds.length === 0 ? '0' : `b.id IN (${placeholders(onlyIds)})`);
    params.push(...onlyIds);
  }

  const wantsTrash = query.filters.some(
    (f) => f.kind === 'is' && f.value === 'trashed' && !f.negated,
  );
  where.push(wantsTrash ? "b.status = 'trashed'" : "b.status <> 'trashed'");

  if (negatedOnly) {
    where.push('b.rowid NOT IN (SELECT rowid FROM bookmarks_fts WHERE bookmarks_fts MATCH ?)');
    params.push(negatedOnly);
  }

  const condition = (filter: Filter): { sql: string; params: unknown[] } | null => {
    switch (filter.kind) {
      case 'tag': {
        const ids = tagIds(db, userId, filter.value);
        return ids.length === 0
          ? { sql: '0', params: [] }
          : {
              sql: `EXISTS (SELECT 1 FROM bookmark_tags bt WHERE bt.bookmark_id = b.id AND bt.tag_id IN (${placeholders(ids)}))`,
              params: ids,
            };
      }
      case 'in': {
        const ids = collectionIds(db, userId, filter.value);
        return ids.length === 0
          ? { sql: '0', params: [] }
          : {
              sql: `EXISTS (SELECT 1 FROM bookmark_collections bc WHERE bc.bookmark_id = b.id AND bc.collection_id IN (${placeholders(ids)}))`,
              params: ids,
            };
      }
      case 'site': {
        // normalized_url is always "https://host[:port]/…" in lower case without "www.".
        const host = likeEscape(filter.value);
        return {
          sql: "(b.normalized_url LIKE ? ESCAPE '\\' OR b.normalized_url LIKE ? ESCAPE '\\' OR b.normalized_url LIKE ? ESCAPE '\\' OR b.normalized_url LIKE ? ESCAPE '\\')",
          params: [
            `https://${host}/%`,
            `https://${host}:%`,
            `https://%.${host}/%`,
            `https://%.${host}:%`,
          ],
        };
      }
      case 'is':
        switch (filter.value) {
          case 'unread':
          case 'reading':
          case 'read':
            return { sql: 'b.read_state = ?', params: [filter.value] };
          case 'pinned':
            return { sql: 'b.pinned = 1', params: [] };
          case 'catalog':
            return { sql: "b.status = 'catalog'", params: [] };
          case 'broken':
          case 'redirect':
            return {
              sql: 'EXISTS (SELECT 1 FROM link_checks lc WHERE lc.bookmark_id = b.id AND lc.state = ?)',
              params: [filter.value],
            };
          case 'trashed':
            return null; // handled above
          case 'archived':
            return {
              sql: "EXISTS (SELECT 1 FROM archives a WHERE a.bookmark_id = b.id AND a.state = 'done')",
              params: [],
            };
          case 'unopened':
            return { sql: 'b.open_count = 0', params: [] };
          case 'reminder':
            return { sql: 'b.remind_at IS NOT NULL', params: [] };
          case 'due':
            return { sql: 'b.remind_at <= ?', params: [Date.now()] };
          case 'watched':
            return {
              sql: 'EXISTS (SELECT 1 FROM page_watches w WHERE w.bookmark_id = b.id)',
              params: [],
            };
          case 'changed':
            return {
              sql: `EXISTS (SELECT 1 FROM page_watches w WHERE w.bookmark_id = b.id
                    AND w.changed_at IS NOT NULL AND (w.seen_at IS NULL OR w.seen_at < w.changed_at))`,
              params: [],
            };
        }
        return null;
      case 'type':
        return { sql: 'b.type = ?', params: [filter.value] };
      case 'source':
        return { sql: 'b.source = ?', params: [filter.value] };
      case 'url':
        // A part of the address; `*` stands for anything (the value is lower case already).
        return {
          sql: "lower(b.url) LIKE ? ESCAPE '\\'",
          params: [`%${likeEscape(filter.value).replaceAll('*', '%')}%`],
        };
      case 'after':
        return { sql: 'b.created_at >= ?', params: [filter.value.getTime()] };
      case 'archive':
        return null; // applied to the text match (textScope)
      case 'before':
        return { sql: 'b.created_at < ?', params: [filter.value.getTime()] };
      case 'opened':
        // Never opened counts as "not since" (so -opened:6m includes it).
        return { sql: 'coalesce(b.last_opened_at, 0) >= ?', params: [filter.value.getTime()] };
      case 'opens':
        return { sql: 'b.open_count >= ?', params: [filter.value] };
      case 'color':
        // "-color:blue" keeps images of another color and everything without one.
        return { sql: "coalesce(b.file_color_bucket, '') = ?", params: [filter.value] };
    }
  };

  for (const filter of query.filters) {
    const c = condition(filter);
    if (!c) continue;
    where.push(filter.negated ? `NOT (${c.sql})` : c.sql);
    params.push(...c.params);
  }

  const from = match
    ? 'FROM bookmarks_fts JOIN bookmarks b ON b.rowid = bookmarks_fts.rowid'
    : 'FROM bookmarks b';
  const matchClause = match ? 'bookmarks_fts MATCH ? AND ' : '';
  const matchParams = match ? [match] : [];
  const whereSql = `WHERE ${matchClause}${where.join(' AND ')}`;
  // Bookmarks with every word inside a word that full-text search did not find (ADR 0091).
  const infixOnly =
    match && infix
      ? {
          sql: `FROM bookmarks b WHERE ${infix.map(() => INFIX_CONDITION).join(' AND ')} AND b.rowid NOT IN (SELECT rowid FROM bookmarks_fts WHERE bookmarks_fts MATCH ?) AND ${where.join(' AND ')}`,
          params: [
            ...infix.flatMap((word) => {
              const like = `%${likeEscape(word)}%`;
              return [like, like, like, like];
            }),
            match,
            ...params,
          ],
          words: infix,
        }
      : null;
  return { match, from, whereSql, matchParams, params, infixOnly };
}

/** Marks every occurrence of the words in `text` like FTS5's highlight() (\u0002…\u0003). */
function markWords(text: string, words: string[]): string | null {
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const word of words) {
    const needle = word.toLowerCase();
    for (
      let at = lower.indexOf(needle);
      at !== -1;
      at = lower.indexOf(needle, at + needle.length)
    ) {
      ranges.push([at, at + needle.length]);
    }
  }
  if (ranges.length === 0) return null;
  ranges.sort((a, b) => a[0] - b[0]);
  let out = '';
  let last = 0;
  for (const [start, end] of ranges) {
    if (start < last) continue;
    out += `${text.slice(last, start)}\u0002${text.slice(start, end)}\u0003`;
    last = end;
  }
  return out + text.slice(last);
}

/** Ids of chunks of at most this many bookmarks are checked per statement. */
const ID_CHUNK = 500;

/**
 * Ids of the user's bookmarks matching the query (trash only with `is:trashed`), newest first;
 * with `onlyIds`, just which of these match. Used by the rule engine (ADR 0045).
 */
export function matchingBookmarkIds(
  db: Db,
  userId: string,
  query: ParsedQuery,
  onlyIds?: string[],
): string[] {
  const run = (ids?: string[]) => {
    const { from, whereSql, matchParams, params, infixOnly } = buildSearch(db, userId, query, ids);
    const found = (
      db.$client
        .prepare(`SELECT b.id AS id ${from} ${whereSql}`)
        .all(...matchParams, ...params) as { id: string }[]
    ).map((row) => row.id);
    if (infixOnly) {
      for (const row of db.$client
        .prepare(`SELECT b.id AS id ${infixOnly.sql}`)
        .all(...infixOnly.params) as { id: string }[])
        found.push(row.id);
    }
    // Ids are time-ordered (UUIDv7): newest first.
    return found.sort().reverse();
  };
  if (!onlyIds) return run();
  const out: string[] = [];
  for (let i = 0; i < onlyIds.length; i += ID_CHUNK)
    out.push(...run(onlyIds.slice(i, i + ID_CHUNK)));
  return out;
}

export function searchBookmarks(
  db: Db,
  userId: string,
  query: ParsedQuery,
  page: { limit: number; offset: number },
): SearchResult {
  const sqlite = db.$client;
  const { match, from, whereSql, matchParams, params, infixOnly } = buildSearch(db, userId, query);
  const infix = infixOnly?.words ?? null;

  const total = (
    sqlite.prepare(`SELECT count(*) AS n ${from} ${whereSql}`).get(...matchParams, ...params) as {
      n: number;
    }
  ).n;

  const select = match
    ? `SELECT b.id AS id, ${HIGHLIGHTS} ${from} ${whereSql} ORDER BY bm25(bookmarks_fts, ${WEIGHTS}), b.id DESC LIMIT ? OFFSET ?`
    : `SELECT b.id AS id, NULL AS hl_title, NULL AS hl_description, NULL AS hl_content ${from} ${whereSql} ORDER BY b.id DESC LIMIT ? OFFSET ?`;
  interface Found {
    id: string;
    hl_title: string | null;
    hl_description: string | null;
    hl_content: string | null;
  }
  const found = sqlite
    .prepare(select)
    .all(...matchParams, ...params, page.limit, page.offset) as Found[];
  // Found inside words only: after all full-text hits, newest first.
  let infixTotal = 0;
  if (infixOnly) {
    infixTotal = (
      sqlite.prepare(`SELECT count(*) AS n ${infixOnly.sql}`).get(...infixOnly.params) as {
        n: number;
      }
    ).n;
    const room = page.limit - found.length;
    if (room > 0 && infixTotal > 0) {
      const skip = Math.max(0, page.offset - total);
      found.push(
        ...(sqlite
          .prepare(
            `SELECT b.id AS id, NULL AS hl_title, NULL AS hl_description, NULL AS hl_content ${infixOnly.sql} ORDER BY b.id DESC LIMIT ? OFFSET ?`,
          )
          .all(...infixOnly.params, room, skip) as Found[]),
      );
    }
  }

  const rows =
    found.length === 0
      ? []
      : db
          .select()
          .from(bookmarks)
          .where(
            inArray(
              bookmarks.id,
              found.map((f) => f.id),
            ),
          )
          .all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const hits = found.flatMap((f): SearchHit[] => {
    const row = byId.get(f.id);
    if (!row) return [];
    // The excerpt only when the archived text itself matched (it then contains markers).
    // Found inside a word only: mark the words where they appear.
    const content = f.hl_content?.includes('\u0002') ? f.hl_content : null;
    const title = f.hl_title ?? (infix ? markWords(row.title, infix) : null);
    const description = f.hl_description ?? (infix ? markWords(row.description, infix) : null);
    return [
      {
        row,
        highlight: match ? { title, description, content } : null,
      },
    ];
  });
  return { hits, total: total + infixTotal };
}
