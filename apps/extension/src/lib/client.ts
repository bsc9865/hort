import {
  apiErrorSchema,
  authResponseSchema,
  bookmarkLookupManyResponseSchema,
  bookmarkLookupResponseSchema,
  bookmarkSchema,
  collectionSummarySchema,
  createBookmarksBatchResponseSchema,
  dashboardSchema,
  tagSchema,
  type Bookmark,
  type CollectionSummary,
  type CreateBookmarkRequest,
  type CreateBookmarksBatchRequest,
  type CreateBookmarksBatchResponse,
  type Dashboard,
  type ErrorCode,
  type UpdateBookmarkRequest,
  type User,
} from '@hort/shared';

/** Only the names are needed; also works with servers before hierarchical tags (ADR 0036). */
const tagNamesSchema = z.object({ items: z.array(tagSchema.pick({ name: true })) });
/** Search hits: only what quick find shows. */
const searchSchema = z.object({
  items: z.array(z.object({ id: z.string(), url: z.string(), title: z.string() })),
  total: z.number().optional(),
});
/** One page of a collection for the browser sync (ADR 0070). */
const collectionPageSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      url: z.string(),
      title: z.string(),
      collections: z.array(z.object({ id: z.string() })).optional(),
    }),
  ),
  nextCursor: z.string().nullable().optional(),
});
/** Lenient about fields newer than the extension needs (works with older servers too). */
const collectionsSchema = z.object({
  items: z.array(
    collectionSummarySchema.extend({
      memberCount: z.number().optional(),
      smartQuery: z.string().nullable().optional(),
    }),
  ),
});
import { z } from 'zod';
import type { Connection } from './settings.js';

/** A failed API call; `code` is an API error code or NETWORK (server not reachable). */
export class HortError extends Error {
  constructor(
    readonly code: ErrorCode | 'NETWORK',
    readonly status: number,
    message: string = code,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'HortError';
  }
}

/** Talks to the Hort REST API with an API token. Every response is validated. */
export class HortClient {
  constructor(
    private readonly connection: Connection,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  private async request<T>(
    method: string,
    path: string,
    schema: z.ZodType<T> | null,
    body?: unknown,
    options: { keepalive?: boolean } = {},
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.connection.serverUrl}/api${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.connection.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // Never send cookies: the token is the only credential.
        credentials: 'omit',
        ...(options.keepalive ? { keepalive: true } : {}),
      });
    } catch (cause) {
      throw new HortError('NETWORK', 0, 'Server not reachable', { cause });
    }
    if (!res.ok) {
      const parsed = apiErrorSchema.safeParse(await res.json().catch(() => null));
      throw new HortError(
        parsed.success ? parsed.data.error.code : 'INTERNAL',
        res.status,
        parsed.success ? parsed.data.error.message : `HTTP ${String(res.status)}`,
      );
    }
    if (schema === null) return undefined as T;
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) throw new HortError('INTERNAL', res.status, 'Unexpected response');
    return parsed.data;
  }

  me(): Promise<User> {
    return this.request('GET', '/auth/me', authResponseSchema).then((r) => r.user);
  }

  lookup(url: string): Promise<Bookmark | null> {
    return this.request(
      'GET',
      `/bookmarks/lookup?url=${encodeURIComponent(url)}`,
      bookmarkLookupResponseSchema,
    ).then((r) => r.bookmark);
  }

  /** Ranked search over library and catalog (same syntax as the web app). */
  async search(
    query: string,
    limit: number,
  ): Promise<{ id: string; url: string; title: string }[]> {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    return (await this.request('GET', `/bookmarks?${params.toString()}`, searchSchema)).items;
  }

  /** Web addresses in a collection or smart list, newest first (at most 100, ADR 0062). */
  async collectionUrls(collectionId: string): Promise<string[]> {
    const params = new URLSearchParams({ collectionId, limit: '100' });
    const { items } = await this.request('GET', `/bookmarks?${params.toString()}`, searchSchema);
    return items.map((item) => item.url).filter((url) => /^https?:\/\//i.test(url));
  }

  async tagNames(): Promise<string[]> {
    const { items } = await this.request('GET', '/tags?limit=500', tagNamesSchema);
    return items.map((tag) => tag.name);
  }

  /** Collections a bookmark can be saved into: smart lists (ADR 0044) hold none. */
  collections(): Promise<CollectionSummary[]> {
    return this.request('GET', '/collections', collectionsSchema).then((r) =>
      r.items
        .filter((item) => item.smartQuery == null)
        .map((item) => ({ ...item, memberCount: item.memberCount ?? 0, smartQuery: null })),
    );
  }

  dashboard(): Promise<Dashboard> {
    return this.request('GET', '/dashboard', dashboardSchema);
  }

  /** Counts that a bookmark was opened (ADR 0049); survives the page navigating away. */
  recordOpen(id: string): Promise<void> {
    return this.request('POST', `/bookmarks/${encodeURIComponent(id)}/opened`, null, undefined, {
      keepalive: true,
    });
  }

  createBookmark(body: CreateBookmarkRequest): Promise<Bookmark> {
    return this.request('POST', '/bookmarks', bookmarkSchema, body);
  }

  /** Archives the page as the browser shows it – pages behind a login (ADR 0095). */
  archivePage(id: string, html: string): Promise<void> {
    return this.request('POST', `/bookmarks/${encodeURIComponent(id)}/archive/page`, null, {
      html,
    });
  }

  updateBookmark(id: string, changes: UpdateBookmarkRequest): Promise<Bookmark> {
    return this.request('PATCH', `/bookmarks/${encodeURIComponent(id)}`, bookmarkSchema, changes);
  }

  /** Saves many pages at once (all tabs of a window); duplicates are skipped by the server. */
  createBatch(body: CreateBookmarksBatchRequest): Promise<CreateBookmarksBatchResponse> {
    return this.request('POST', '/bookmarks/batch', createBookmarksBatchResponseSchema, body);
  }

  /** All bookmarks of a collection (with sub-collections), page by page (ADR 0070). */
  async collectionItems(
    collectionId: string,
  ): Promise<{ id: string; url: string; title: string; collectionIds: string[] }[]> {
    const items: { id: string; url: string; title: string; collectionIds: string[] }[] = [];
    let cursor: string | null = null;
    do {
      const params = new URLSearchParams({ collectionId, limit: '100' });
      if (cursor) params.set('cursor', cursor);
      const page = await this.request(
        'GET',
        `/bookmarks?${params.toString()}`,
        collectionPageSchema,
      );
      for (const item of page.items) {
        items.push({
          id: item.id,
          url: item.url,
          title: item.title,
          collectionIds: (item.collections ?? []).map((c) => c.id),
        });
      }
      cursor = page.nextCursor ?? null;
    } while (cursor && items.length < 5000);
    return items;
  }

  /** Texts of a bookmark's highlights (ADR 0071). */
  async highlightTexts(bookmarkId: string): Promise<string[]> {
    const { items } = await this.request(
      'GET',
      `/bookmarks/${encodeURIComponent(bookmarkId)}/highlights`,
      z.object({ items: z.array(z.object({ text: z.string() })) }),
    );
    return items.map((item) => item.text);
  }

  /** Saves a highlight made on the live page; the reader view anchors it by its context. */
  async addHighlight(
    bookmarkId: string,
    highlight: { text: string; prefix: string; suffix: string },
  ): Promise<void> {
    await this.request('POST', `/bookmarks/${encodeURIComponent(bookmarkId)}/highlights`, null, {
      ...highlight,
      position: 0,
      color: 'yellow',
      note: '',
    });
  }

  /** Adds bookmarks to a collection (bulk, undoable on the server). */
  async addToCollection(ids: string[], collectionId: string): Promise<void> {
    if (ids.length === 0) return;
    await this.request('POST', '/bookmarks/bulk', null, {
      ids,
      action: { type: 'addToCollection', collectionId },
    });
  }

  /** Replaces the collections of a bookmark. */
  async setCollections(id: string, collectionIds: string[]): Promise<void> {
    await this.request('PATCH', `/bookmarks/${encodeURIComponent(id)}`, null, { collectionIds });
  }

  /** Bookmark ids of the URLs that are already saved. */
  async lookupMany(urls: string[]): Promise<Map<string, string>> {
    if (urls.length === 0) return new Map();
    const { matches } = await this.request(
      'POST',
      '/bookmarks/lookup',
      bookmarkLookupManyResponseSchema,
      { urls },
    );
    return new Map(matches.map((match) => [match.url, match.bookmarkId]));
  }

  /**
   * A cached image (favicon) as a data URL, or null. Assets need the token, so `<img src>`
   * cannot load them directly.
   */
  async assetDataUrl(path: string): Promise<string | null> {
    if (!path.startsWith('/api/assets/')) return null;
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.connection.serverUrl}${path}`, {
        headers: { authorization: `Bearer ${this.connection.token}` },
        credentials: 'omit',
      });
    } catch {
      // Offline: the letter placeholder stays.
      return null;
    }
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : null);
      };
      reader.onerror = () => {
        resolve(null);
      };
      reader.readAsDataURL(blob);
    });
  }

  /** Places the bookmark in a cockpit group; already being there is fine. */
  async addToGroup(groupId: string, bookmarkId: string): Promise<void> {
    try {
      await this.request('POST', '/dashboard/items', null, { groupId, bookmarkId });
    } catch (error) {
      if (!(error instanceof HortError && error.code === 'CONFLICT')) throw error;
    }
  }
}
