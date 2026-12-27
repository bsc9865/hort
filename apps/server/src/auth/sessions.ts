import { createHash, randomBytes } from 'node:crypto';
import { eq, lt, sessions, users, type Db, type SessionRow, type UserRow } from '@hort/db';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Sliding expiry: once less than half the lifetime remains, the session is extended. */
const SESSION_REFRESH_THRESHOLD_MS = SESSION_TTL_MS / 2;
/** "Last active" in the user list is written at most this often per session (saves writes). */
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
}

export function createSession(
  db: Db,
  userId: string,
  userAgent: string | undefined,
  now = new Date(),
): CreatedSession {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  db.insert(sessions)
    .values({
      id: hashToken(token),
      userId,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      userAgent: userAgent?.slice(0, 512) ?? null,
    })
    .run();
  return { token, expiresAt };
}

export interface ValidSession {
  session: SessionRow;
  user: UserRow;
  /** True when the expiry was extended and the cookie should be re-issued. */
  refreshed: boolean;
}

/** Returns the session and its user, or `null` if the token is unknown or expired. */
export function validateSession(db: Db, token: string, now = new Date()): ValidSession | null {
  const id = hashToken(token);
  const row = db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .get();
  if (!row) return null;

  if (row.session.expiresAt.getTime() <= now.getTime()) {
    db.delete(sessions).where(eq(sessions.id, id)).run();
    return null;
  }

  if (row.session.expiresAt.getTime() - now.getTime() < SESSION_REFRESH_THRESHOLD_MS) {
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    db.update(sessions).set({ expiresAt, lastSeenAt: now }).where(eq(sessions.id, id)).run();
    return {
      session: { ...row.session, expiresAt, lastSeenAt: now },
      user: row.user,
      refreshed: true,
    };
  }

  if (now.getTime() - row.session.lastSeenAt.getTime() >= LAST_SEEN_INTERVAL_MS) {
    db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, id)).run();
    return { session: { ...row.session, lastSeenAt: now }, user: row.user, refreshed: false };
  }
  return { ...row, refreshed: false };
}

export function deleteSession(db: Db, token: string): void {
  db.delete(sessions)
    .where(eq(sessions.id, hashToken(token)))
    .run();
}

export function deleteExpiredSessions(db: Db, now = new Date()): number {
  return db.delete(sessions).where(lt(sessions.expiresAt, now)).run().changes;
}
