import { randomBytes } from 'node:crypto';
import { and, apiTokens, eq, users, type ApiTokenRow, type Db, type UserRow } from '@hort/db';
import { API_TOKEN_PREFIX, type ApiToken, type TokenScope } from '@hort/shared';
import { hashToken } from './sessions.js';

/** lastUsedAt is written at most this often per token (saves a write on every request). */
const LAST_USED_RESOLUTION_MS = 60 * 1000;
/** Characters of the token kept for display ("hort_AbCd…"). */
const DISPLAY_PREFIX_LENGTH = API_TOKEN_PREFIX.length + 6;

export interface NewApiToken {
  name: string;
  scope: TokenScope;
  expiresInDays?: number | null | undefined;
}

export function toApiToken(row: ApiTokenRow): ApiToken {
  return {
    id: row.id,
    name: row.name,
    scope: row.scope,
    prefix: row.prefix,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
}

/** Creates a token; the raw value is returned once and only its hash is stored. */
export function createApiToken(
  db: Db,
  userId: string,
  input: NewApiToken,
  now = new Date(),
): { row: ApiTokenRow; token: string } {
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  const row = db
    .insert(apiTokens)
    .values({
      userId,
      name: input.name,
      scope: input.scope,
      tokenHash: hashToken(token),
      prefix: token.slice(0, DISPLAY_PREFIX_LENGTH),
      createdAt: now,
      expiresAt: input.expiresInDays
        ? new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000)
        : null,
    })
    .returning()
    .get();
  return { row, token };
}

export function listApiTokens(db: Db, userId: string): ApiTokenRow[] {
  return db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(apiTokens.createdAt)
    .all();
}

/** Deletes (revokes) a token of the user; false if there is no such token. */
export function revokeApiToken(db: Db, userId: string, id: string): boolean {
  return (
    db
      .delete(apiTokens)
      .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId)))
      .run().changes > 0
  );
}

/** Resolves a raw token to its row and user, or `null` if unknown or expired. */
export function validateApiToken(
  db: Db,
  token: string,
  now = new Date(),
): { token: ApiTokenRow; user: UserRow } | null {
  if (!token.startsWith(API_TOKEN_PREFIX)) return null;
  const row = db
    .select({ token: apiTokens, user: users })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(eq(apiTokens.tokenHash, hashToken(token)))
    .get();
  if (!row) return null;
  if (row.token.expiresAt && row.token.expiresAt.getTime() <= now.getTime()) return null;
  const last = row.token.lastUsedAt?.getTime() ?? 0;
  if (now.getTime() - last >= LAST_USED_RESOLUTION_MS) {
    db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.token.id)).run();
    return { token: { ...row.token, lastUsedAt: now }, user: row.user };
  }
  return row;
}
