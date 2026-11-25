import { apiTokens, eq } from '@hort/db';
import {
  apiTokenListResponseSchema,
  bookmarkLookupResponseSchema,
  bookmarkSchema,
  createApiTokenResponseSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { tokenAllows } from '../auth/middleware.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

async function signedIn() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const createToken = async (body: Record<string, unknown> = {}) => {
    const res = await client.post('/api/tokens', { name: 'Extension', ...body });
    expect(res.status).toBe(201);
    return createApiTokenResponseSchema.parse(await res.json());
  };
  /** A client without cookies that authenticates with the token only. */
  const withToken = (token: string, extra: Record<string, string> = {}) =>
    createClient(ctx.app, { authorization: `Bearer ${token}`, ...extra });
  return { ...ctx, client, createToken, withToken };
}

describe('API tokens', () => {
  it('creates a token shown once, lists it without the value and stores only a hash', async () => {
    const { client, createToken, db } = await signedIn();
    const created = await createToken();
    expect(created.token).toMatch(/^hort_[\w-]{43}$/);
    expect(created).toMatchObject({ name: 'Extension', scope: 'write', expiresAt: null });
    expect(created.token.startsWith(created.prefix)).toBe(true);

    const list = apiTokenListResponseSchema.parse(await (await client.get('/api/tokens')).json());
    expect(list.items).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(created.token);

    const row = db.select().from(apiTokens).where(eq(apiTokens.id, created.id)).get();
    expect(row?.tokenHash).not.toContain(created.token);
  });

  it('authenticates bearer requests, also cross-origin (browser extensions)', async () => {
    const { createToken, withToken } = await signedIn();
    const { token } = await createToken();
    const api = withToken(token, { origin: 'chrome-extension://abcdef' });
    const res = await api.post('/api/bookmarks', { url: 'https://example.org/a', title: 'A' });
    expect(res.status).toBe(201);
    expect(bookmarkSchema.parse(await res.json()).title).toBe('A');
    expect((await api.get('/api/auth/me')).status).toBe(200);
  });

  it('records when a token was last used', async () => {
    const { client, createToken, withToken } = await signedIn();
    const { token, id } = await createToken();
    await withToken(token).get('/api/bookmarks');
    const list = apiTokenListResponseSchema.parse(await (await client.get('/api/tokens')).json());
    expect(list.items.find((t) => t.id === id)?.lastUsedAt).not.toBeNull();
  });

  it('rejects unknown, revoked and expired tokens instead of falling back to the cookie', async () => {
    const { client, createToken, withToken, db } = await signedIn();
    await expectApiError(await withToken('hort_nope').get('/api/bookmarks'), 401, 'UNAUTHORIZED');
    await expectApiError(
      await client.get('/api/bookmarks', { authorization: 'Bearer hort_nope' }),
      401,
      'UNAUTHORIZED',
    );

    const revoked = await createToken();
    expect((await client.delete(`/api/tokens/${revoked.id}`)).status).toBe(204);
    await expectApiError(await withToken(revoked.token).get('/api/bookmarks'), 401, 'UNAUTHORIZED');

    const expired = await createToken({ expiresInDays: 1 });
    expect(expired.expiresAt).not.toBeNull();
    db.update(apiTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiTokens.id, expired.id))
      .run();
    await expectApiError(await withToken(expired.token).get('/api/bookmarks'), 401, 'UNAUTHORIZED');
  });

  it('limits read tokens to reading', async () => {
    const { createToken, withToken } = await signedIn();
    const api = withToken((await createToken({ scope: 'read' })).token);
    expect((await api.get('/api/bookmarks')).status).toBe(200);
    await expectApiError(
      await api.post('/api/bookmarks', { url: 'https://example.org/' }),
      403,
      'FORBIDDEN',
    );
  });

  it('keeps account and token management to real sign-ins', async () => {
    const { createToken, withToken } = await signedIn();
    const api = withToken((await createToken()).token);
    await expectApiError(await api.get('/api/tokens'), 403, 'FORBIDDEN');
    await expectApiError(await api.post('/api/tokens', { name: 'more' }), 403, 'FORBIDDEN');
    await expectApiError(await api.post('/api/auth/logout'), 403, 'FORBIDDEN');
  });

  it('only lets users see and revoke their own tokens', async () => {
    const { client, createToken, app, db } = await signedIn();
    const mine = await createToken();
    setRegistrationOpen(db, true);
    const other = createClient(app);
    await other.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    const list = apiTokenListResponseSchema.parse(await (await other.get('/api/tokens')).json());
    expect(list.items).toEqual([]);
    await expectApiError(await other.delete(`/api/tokens/${mine.id}`), 404, 'NOT_FOUND');
    expect((await client.get('/api/tokens')).status).toBe(200);
  });

  it('validates the request', async () => {
    const { client } = await signedIn();
    await expectApiError(await client.post('/api/tokens', { name: ' ' }), 400, 'VALIDATION_FAILED');
    await expectApiError(
      await client.post('/api/tokens', { name: 'x', scope: 'admin' }),
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('tokenAllows', () => {
  it('applies scopes and session-only routes', () => {
    expect(tokenAllows('read', 'GET', '/api/bookmarks')).toBe(true);
    expect(tokenAllows('read', 'DELETE', '/api/bookmarks/x')).toBe(false);
    expect(tokenAllows('write', 'DELETE', '/api/bookmarks/x')).toBe(true);
    expect(tokenAllows('write', 'GET', '/api/auth/me')).toBe(true);
    expect(tokenAllows('write', 'GET', '/api/auth/session')).toBe(false);
    expect(tokenAllows('write', 'GET', '/api/tokens')).toBe(false);
    expect(tokenAllows('write', 'DELETE', '/api/tokens/x')).toBe(false);
  });
});

describe('GET /bookmarks/lookup', () => {
  it('finds saved URLs by their normalized form and ignores the trash', async () => {
    const { client } = await signedIn();
    const lookup = async (url: string) =>
      bookmarkLookupResponseSchema.parse(
        await (await client.get(`/api/bookmarks/lookup?url=${encodeURIComponent(url)}`)).json(),
      ).bookmark;
    expect(await lookup('https://example.org/page')).toBeNull();
    const saved = bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: 'https://example.org/page', tags: ['t'] })
      ).json(),
    );
    const found = await lookup('https://EXAMPLE.org/page#section');
    expect(found?.id).toBe(saved.id);
    expect(found?.tags).toEqual(['t']);

    await client.delete(`/api/bookmarks/${saved.id}`);
    expect(await lookup('https://example.org/page')).toBeNull();
    await expectApiError(
      await client.get('/api/bookmarks/lookup?url=javascript:alert(1)'),
      400,
      'VALIDATION_FAILED',
    );
  });
});
