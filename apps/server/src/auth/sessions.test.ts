import { eq, openDatabase, runMigrations, sessions, users, type DatabaseHandle } from '@hort/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LAST_SEEN_INTERVAL_MS,
  SESSION_TTL_MS,
  createSession,
  deleteExpiredSessions,
  deleteSession,
  hashToken,
  validateSession,
} from './sessions.js';

let handle: DatabaseHandle;
let userId: string;
const DAY = 24 * 60 * 60 * 1000;
const t0 = new Date('2026-01-01T00:00:00Z');
const at = (ms: number) => new Date(t0.getTime() + ms);

beforeEach(() => {
  handle = openDatabase(':memory:');
  runMigrations(handle.db);
  userId = handle.db
    .insert(users)
    .values({ email: 'ada@example.org', passwordHash: 'x' })
    .returning()
    .get().id;
});
afterEach(() => {
  handle.close();
});

describe('sessions', () => {
  it('stores only the token hash', () => {
    const { token } = createSession(handle.db, userId, 'UA', t0);
    const row = handle.db.select().from(sessions).get();
    expect(row?.id).toBe(hashToken(token));
    expect(row?.id).not.toContain(token);
    expect(token.length).toBeGreaterThanOrEqual(43);
  });

  it('validates a fresh token and returns the user', () => {
    const { token } = createSession(handle.db, userId, undefined, t0);
    const result = validateSession(handle.db, token, at(DAY));
    expect(result?.user.id).toBe(userId);
    expect(result?.refreshed).toBe(false);
  });

  it('keeps "last active" current, writing at most every few minutes', () => {
    const { token } = createSession(handle.db, userId, undefined, t0);
    const lastSeen = () => handle.db.select().from(sessions).get()?.lastSeenAt.getTime();
    validateSession(handle.db, token, at(LAST_SEEN_INTERVAL_MS - 1000));
    expect(lastSeen()).toBe(t0.getTime());
    validateSession(handle.db, token, at(LAST_SEEN_INTERVAL_MS));
    expect(lastSeen()).toBe(at(LAST_SEEN_INTERVAL_MS).getTime());
  });

  it('rejects unknown tokens', () => {
    expect(validateSession(handle.db, 'nope', t0)).toBeNull();
  });

  it('extends the expiry once less than half the lifetime remains', () => {
    const { token } = createSession(handle.db, userId, undefined, t0);
    const later = at(SESSION_TTL_MS / 2 + DAY);
    const result = validateSession(handle.db, token, later);
    expect(result?.refreshed).toBe(true);
    expect(result?.session.expiresAt.getTime()).toBe(later.getTime() + SESSION_TTL_MS);
  });

  it('rejects and deletes expired sessions', () => {
    const { token } = createSession(handle.db, userId, undefined, t0);
    expect(validateSession(handle.db, token, at(SESSION_TTL_MS))).toBeNull();
    expect(handle.db.select().from(sessions).all()).toHaveLength(0);
  });

  it('deletes a session by token', () => {
    const { token } = createSession(handle.db, userId, undefined, t0);
    deleteSession(handle.db, token);
    expect(validateSession(handle.db, token, t0)).toBeNull();
  });

  it('cleans up only expired sessions', () => {
    createSession(handle.db, userId, undefined, t0);
    createSession(handle.db, userId, undefined, at(20 * DAY));
    expect(deleteExpiredSessions(handle.db, at(SESSION_TTL_MS + DAY))).toBe(1);
  });

  it('sessions disappear with their user', () => {
    createSession(handle.db, userId, undefined, t0);
    handle.db.delete(users).where(eq(users.id, userId)).run();
    expect(handle.db.select().from(sessions).all()).toHaveLength(0);
  });
});
