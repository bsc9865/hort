import {
  apiErrorSchema,
  authResponseSchema,
  bookmarkLookupResponseSchema,
  bookmarkSchema,
  collectionListResponseSchema,
  dashboardSchema,
  tagListResponseSchema,
  type Bookmark,
  type CollectionSummary,
  type CreateBookmarkRequest,
  type Dashboard,
  type ErrorCode,
  type UpdateBookmarkRequest,
  type User,
} from '@hort/shared';
import type { z } from 'zod';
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

  async tagNames(): Promise<string[]> {
    const { items } = await this.request('GET', '/tags?limit=500', tagListResponseSchema);
    return items.map((tag) => tag.name);
  }

  collections(): Promise<CollectionSummary[]> {
    return this.request('GET', '/collections', collectionListResponseSchema).then((r) => r.items);
  }

  dashboard(): Promise<Dashboard> {
    return this.request('GET', '/dashboard', dashboardSchema);
  }

  createBookmark(body: CreateBookmarkRequest): Promise<Bookmark> {
    return this.request('POST', '/bookmarks', bookmarkSchema, body);
  }

  updateBookmark(id: string, changes: UpdateBookmarkRequest): Promise<Bookmark> {
    return this.request('PATCH', `/bookmarks/${encodeURIComponent(id)}`, bookmarkSchema, changes);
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
