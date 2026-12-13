import {
  and,
  bookmarkCollections,
  bookmarks,
  desc,
  eq,
  inArray,
  ne,
  snapshots,
  type Db,
} from '@hort/db';
import { resources } from '@hort/i18n';
import { isEmptyQuery, parseQuery } from '@hort/search';
import type { Locale } from '@hort/shared';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../app.js';
import { basicTokenAuth } from '../auth/basic.js';
import { RateLimiter } from '../auth/rate-limit.js';
import { expectedOrigin } from '../auth/request-info.js';
import { requireUser } from '../auth/require-user.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { AppError } from '../errors.js';
import { buildEpub } from '../export/epub.js';
import { collectionBook, epubFileName, readerChapters } from '../export/epub-service.js';
import { matchingBookmarkIds } from '../search/execute.js';
import {
  ACQUISITION_TYPE,
  bookEntry,
  NAVIGATION_TYPE,
  navigationEntry,
  OPENSEARCH_TYPE,
  toOpdsFeed,
  toOpenSearch,
  type OpdsEntry,
  type OpdsFeed,
} from './feed.js';

/** Books per catalog page. */
export const OPDS_PAGE_SIZE = 50;
/** Wrong tokens per client address and quarter hour. */
const BASIC_FAILURES = 20;
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const PAGE_MAX = 10_000;

type Labels = (typeof resources)['en']['translation']['opdsText'];
const labels = (locale: Locale): Labels => resources[locale].translation.opdsText;
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? '');

/**
 * Ids of the user's bookmarks with a reader view (trash excluded), newest first; only those in
 * `within` when given.
 */
function readerIds(db: Db, userId: string, options: { unread?: boolean; within?: string[] }) {
  const ids = db
    .select({ id: bookmarks.id })
    .from(bookmarks)
    .innerJoin(
      snapshots,
      and(eq(snapshots.bookmarkId, bookmarks.id), eq(snapshots.kind, 'readable')),
    )
    .where(
      and(
        eq(bookmarks.userId, userId),
        ne(bookmarks.status, 'trashed'),
        options.unread ? eq(bookmarks.readState, 'unread') : undefined,
      ),
    )
    .orderBy(desc(bookmarks.createdAt), desc(bookmarks.id))
    .all()
    .map((row) => row.id);
  if (!options.within) return ids;
  const wanted = new Set(options.within);
  return ids.filter((id) => wanted.has(id));
}

/** Bookmarks in a collection or below it. */
function collectionMembers(db: Db, scope: string[]): string[] {
  return db
    .selectDistinct({ id: bookmarkCollections.bookmarkId })
    .from(bookmarkCollections)
    .where(inArray(bookmarkCollections.collectionId, scope))
    .all()
    .map((row) => row.id);
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return undefined; // Not every saved address parses; the entry just has no author.
  }
};

/** Book entries for one page of ids, in their order. */
function bookEntries(db: Db, root: string, ids: string[]): OpdsEntry[] {
  if (ids.length === 0) return [];
  const rows = new Map(
    db
      .select()
      .from(bookmarks)
      .where(inArray(bookmarks.id, ids))
      .all()
      .map((row) => [row.id, row]),
  );
  return ids.flatMap((id) => {
    const row = rows.get(id);
    if (!row) return [];
    const author = hostOf(row.url);
    return [
      bookEntry(root, {
        id: `urn:hort:bookmark:${row.id}`,
        title: row.title !== '' ? row.title : row.url,
        updated: row.updatedAt,
        ...(row.description ? { summary: row.description } : {}),
        ...(author === undefined ? {} : { author }),
        path: `/bookmarks/${row.id}/epub`,
        url: row.url,
      }),
    ];
  });
}

function pageOf(c: Context<AppEnv>): number {
  const page = Number.parseInt(c.req.query('page') ?? '1', 10);
  return Number.isFinite(page) ? Math.min(Math.max(page, 1), PAGE_MAX) : 1;
}

/** Paging links for `path` (which may carry a query already). */
function paging(path: string, page: number, total: number) {
  const at = (n: number) => `${path}${path.includes('?') ? '&' : '?'}page=${String(n)}`;
  return {
    ...(page * OPDS_PAGE_SIZE < total ? { next: at(page + 1) } : {}),
    ...(page > 1 ? { previous: at(page - 1) } : {}),
  };
}

function send(c: Context<AppEnv>, xml: string, type: string) {
  return c.body(xml, 200, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex',
  });
}

function sendFeed(c: Context<AppEnv>, feed: OpdsFeed) {
  return send(c, toOpdsFeed(feed), feed.kind === 'navigation' ? NAVIGATION_TYPE : ACQUISITION_TYPE);
}

function sendBook(c: Context<AppEnv>, book: Buffer, fileName: string) {
  return c.body(new Uint8Array(book), 200, {
    'Content-Type': 'application/epub+zip',
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Cache-Control': 'private, no-store',
  });
}

/**
 * OPDS 1.2 catalog for e-reader apps (ADR 0103): the articles with a reader view as e-books,
 * by recency, unread, collection and search. Basic auth with an API token as password.
 */
export function opdsRoutes() {
  const router = new Hono<AppEnv>();
  router.use('*', basicTokenAuth(new RateLimiter(BASIC_FAILURES, FIFTEEN_MINUTES)));

  /** One page of books as an acquisition feed, after `before` (sub-catalogs and the like). */
  const booksFeed = (
    c: Context<AppEnv>,
    feed: { id: string; title: string; self: string },
    ids: string[],
    before: OpdsEntry[] = [],
  ) => {
    const root = `${expectedOrigin(c)}/opds`;
    const page = pageOf(c);
    const slice = ids.slice((page - 1) * OPDS_PAGE_SIZE, page * OPDS_PAGE_SIZE);
    return sendFeed(c, {
      ...feed,
      kind: 'acquisition',
      root,
      updated: new Date(),
      entries: [...(page === 1 ? before : []), ...bookEntries(c.var.deps.db, root, slice)],
      ...paging(feed.self, page, ids.length),
    });
  };

  router.get('/', (c) => {
    const user = requireUser(c);
    const l = labels(user.locale);
    const root = `${expectedOrigin(c)}/opds`;
    const now = new Date();
    const item = (key: 'recent' | 'unread' | 'collections', kind: OpdsFeed['kind']) =>
      navigationEntry(
        root,
        {
          id: `urn:hort:opds:${key}`,
          title: l[key],
          summary: l[`${key}Hint`],
          path: `/${key}`,
          updated: now,
        },
        kind,
      );
    return sendFeed(c, {
      id: 'urn:hort:opds',
      title: l.catalog,
      updated: now,
      kind: 'navigation',
      root,
      self: '',
      entries: [
        item('recent', 'acquisition'),
        item('unread', 'acquisition'),
        item('collections', 'navigation'),
      ],
    });
  });

  router.get('/search.xml', (c) => {
    const user = requireUser(c);
    return send(
      c,
      toOpenSearch(`${expectedOrigin(c)}/opds`, labels(user.locale).catalog),
      OPENSEARCH_TYPE,
    );
  });

  router.get('/recent', (c) => {
    const user = requireUser(c);
    const ids = readerIds(c.var.deps.db, user.id, {});
    return booksFeed(
      c,
      { id: 'urn:hort:opds:recent', title: labels(user.locale).recent, self: '/recent' },
      ids,
    );
  });

  router.get('/unread', (c) => {
    const user = requireUser(c);
    const ids = readerIds(c.var.deps.db, user.id, { unread: true });
    return booksFeed(
      c,
      { id: 'urn:hort:opds:unread', title: labels(user.locale).unread, self: '/unread' },
      ids,
    );
  });

  router.get('/search', (c) => {
    const user = requireUser(c);
    const text = (c.req.query('q') ?? '').trim().slice(0, 500);
    const query = parseQuery(text);
    const ids = isEmptyQuery(query)
      ? []
      : readerIds(c.var.deps.db, user.id, {
          within: matchingBookmarkIds(c.var.deps.db, user.id, query),
        });
    return booksFeed(
      c,
      {
        id: `urn:hort:opds:search:${text}`,
        title: fill(labels(user.locale).search, { query: text }),
        self: `/search?q=${encodeURIComponent(text)}`,
      },
      ids,
    );
  });

  router.get('/collections', (c) => {
    const user = requireUser(c);
    const l = labels(user.locale);
    const root = `${expectedOrigin(c)}/opds`;
    const now = new Date();
    const tree = loadCollectionTree(c.var.deps.db, user.id);
    return sendFeed(c, {
      id: 'urn:hort:opds:collections',
      title: l.collections,
      updated: now,
      kind: 'navigation',
      root,
      self: '/collections',
      entries: (tree.children.get(null) ?? []).map((node) =>
        navigationEntry(
          root,
          {
            id: `urn:hort:collection:${node.id}`,
            title: node.name,
            path: `/collections/${node.id}`,
            updated: now,
          },
          'acquisition',
        ),
      ),
    });
  });

  router.get('/collections/:id', (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const l = labels(user.locale);
    const root = `${expectedOrigin(c)}/opds`;
    const tree = loadCollectionTree(db, user.id);
    const node = tree.byId.get(c.req.param('id'));
    if (!node) throw new AppError('NOT_FOUND', 'Collection not found');
    const now = new Date();
    const within =
      node.smartQuery === null
        ? collectionMembers(db, tree.descendants(node.id))
        : matchingBookmarkIds(db, user.id, parseQuery(node.smartQuery));
    const ids = readerIds(db, user.id, { within });
    const before: OpdsEntry[] = (tree.children.get(node.id) ?? []).map((child) =>
      navigationEntry(
        root,
        {
          id: `urn:hort:collection:${child.id}`,
          title: child.name,
          path: `/collections/${child.id}`,
          updated: now,
        },
        'acquisition',
      ),
    );
    // The whole collection as one book (normal collections; smart lists have no such export).
    if (node.smartQuery === null && ids.length > 0) {
      before.unshift(
        bookEntry(root, {
          id: `urn:hort:collection-book:${node.id}`,
          title: fill(l.wholeCollection, { name: node.name }),
          summary: l.wholeCollectionHint,
          updated: now,
          path: `/collections/${node.id}/epub`,
        }),
      );
    }
    return booksFeed(
      c,
      { id: `urn:hort:collection:${node.id}`, title: node.name, self: `/collections/${node.id}` },
      ids,
      before,
    );
  });

  router.get('/bookmarks/:id/epub', (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const [chapter] = readerChapters(db, services.archive.files, user.id, [c.req.param('id')]);
    if (!chapter) throw new AppError('NOT_FOUND', 'No reader view');
    const book = buildEpub({ title: chapter.title, lang: user.locale, chapters: [chapter] });
    return sendBook(c, book, epubFileName(chapter.title));
  });

  router.get('/collections/:id/epub', (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const result = collectionBook(db, services.archive.files, user, c.req.param('id'));
    if (!result) throw new AppError('NOT_FOUND', 'No reader views in this collection');
    return sendBook(c, result.book, result.fileName);
  });

  return router;
}
