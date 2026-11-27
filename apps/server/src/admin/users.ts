import { randomBytes } from 'node:crypto';
import {
  and,
  eq,
  gt,
  invites,
  isNull,
  ne,
  sessions,
  sql,
  users,
  type Db,
  type DbExecutor,
} from '@hort/db';
import type { AdminUser, CreatedLink, Invite, UserRole } from '@hort/shared';
import { AppError } from '../errors.js';
import { hashToken } from '../auth/sessions.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Reset links are short-lived: they replace a password. */
const RESET_TTL_MS = DAY_MS;

export function listUsers(db: Db): AdminUser[] {
  const rows = db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
      totpEnabledAt: users.totpEnabledAt,
      bookmarks: sql<number>`(select count(*) from bookmarks b where b.user_id = users.id and b.status <> 'trashed')`,
      lastSeenAt: sql<
        number | null
      >`(select max(s.last_seen_at) from sessions s where s.user_id = users.id)`,
    })
    .from(users)
    .orderBy(users.createdAt)
    .all();
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    bookmarks: row.bookmarks,
    twoFactor: row.totpEnabledAt !== null,
    lastSeenAt: row.lastSeenAt === null ? null : new Date(row.lastSeenAt).toISOString(),
  }));
}

function findUser(db: DbExecutor, id: string) {
  const user = db.select().from(users).where(eq(users.id, id)).get();
  if (!user) throw new AppError('NOT_FOUND', 'User not found');
  return user;
}

function otherAdmins(db: DbExecutor, id: string): number {
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(users)
      .where(and(eq(users.role, 'admin'), ne(users.id, id)))
      .get()?.n ?? 0
  );
}

/** Changes a role; the instance always keeps at least one administrator. */
export function setUserRole(db: Db, id: string, role: UserRole): AdminUser {
  db.transaction((tx) => {
    const user = findUser(tx, id);
    if (user.role === 'admin' && role !== 'admin' && otherAdmins(tx, id) === 0) {
      throw new AppError('CONFLICT', 'The last administrator cannot lose the role');
    }
    tx.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, id)).run();
  });
  const updated = listUsers(db).find((user) => user.id === id);
  if (!updated) throw new AppError('NOT_FOUND', 'User not found');
  return updated;
}

/** Deletes an account with all its data (bookmarks, collections, cockpit, shares, tokens …). */
export function deleteUser(db: Db, actorId: string, id: string): void {
  if (actorId === id) throw new AppError('CONFLICT', 'You cannot delete your own account here');
  db.transaction((tx) => {
    const user = findUser(tx, id);
    if (user.role === 'admin' && otherAdmins(tx, id) === 0) {
      throw new AppError('CONFLICT', 'The last administrator cannot be deleted');
    }
    tx.delete(users).where(eq(users.id, id)).run();
  });
}

const newToken = () => randomBytes(32).toString('base64url');

export function createInvite(
  db: Db,
  actorId: string,
  input: { role: UserRole; expiresInDays: number },
  now = new Date(),
): CreatedLink {
  const token = newToken();
  const expiresAt = new Date(now.getTime() + input.expiresInDays * DAY_MS);
  db.insert(invites)
    .values({
      tokenHash: hashToken(token),
      kind: 'invite',
      role: input.role,
      createdBy: actorId,
      expiresAt,
      createdAt: now,
    })
    .run();
  return { path: `/register?invite=${token}`, expiresAt: expiresAt.toISOString() };
}

/** Open invites (unused, not expired). */
export function listInvites(db: Db, now = new Date()): Invite[] {
  return db
    .select()
    .from(invites)
    .where(and(eq(invites.kind, 'invite'), isNull(invites.usedAt), gt(invites.expiresAt, now)))
    .orderBy(invites.createdAt)
    .all()
    .map((row) => ({
      id: row.id,
      role: row.role,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
}

export function deleteInvite(db: Db, id: string): void {
  const removed = db
    .delete(invites)
    .where(and(eq(invites.id, id), eq(invites.kind, 'invite')))
    .run();
  if (removed.changes === 0) throw new AppError('NOT_FOUND', 'Invite not found');
}

/** A one-time link to set a new password (Hort sends no email); replaces older reset links. */
export function createResetLink(
  db: Db,
  actorId: string,
  userId: string,
  now = new Date(),
): CreatedLink {
  const token = newToken();
  const expiresAt = new Date(now.getTime() + RESET_TTL_MS);
  db.transaction((tx) => {
    findUser(tx, userId);
    tx.delete(invites)
      .where(and(eq(invites.kind, 'reset'), eq(invites.userId, userId), isNull(invites.usedAt)))
      .run();
    tx.insert(invites)
      .values({
        tokenHash: hashToken(token),
        kind: 'reset',
        userId,
        createdBy: actorId,
        expiresAt,
        createdAt: now,
      })
      .run();
  });
  return { path: `/reset-password?token=${token}`, expiresAt: expiresAt.toISOString() };
}

/** A live (unused, not expired) link of the given kind, or undefined. */
export function findLink(
  db: DbExecutor,
  kind: 'invite' | 'reset',
  token: string,
  now = new Date(),
) {
  return db
    .select()
    .from(invites)
    .where(
      and(
        eq(invites.tokenHash, hashToken(token)),
        eq(invites.kind, kind),
        isNull(invites.usedAt),
        gt(invites.expiresAt, now),
      ),
    )
    .get();
}

/** Marks a link used; false if someone else used it first (single use, also under races). */
export function useLink(
  db: DbExecutor,
  id: string,
  usedBy: string | null,
  now = new Date(),
): boolean {
  return (
    db
      .update(invites)
      .set({ usedAt: now, ...(usedBy ? { userId: usedBy } : {}) })
      .where(and(eq(invites.id, id), isNull(invites.usedAt)))
      .run().changes === 1
  );
}

export function resetEmail(db: Db, token: string): string | null {
  const link = findLink(db, 'reset', token);
  if (!link?.userId) return null;
  return (
    db.select({ email: users.email }).from(users).where(eq(users.id, link.userId)).get()?.email ??
    null
  );
}

/** Sets the new password and signs out every session; 2FA stays as it is. */
export function resetPassword(db: Db, token: string, passwordHash: string): void {
  db.transaction((tx) => {
    const link = findLink(tx, 'reset', token);
    if (!link?.userId || !useLink(tx, link.id, null)) {
      throw new AppError('NOT_FOUND', 'The link is invalid or expired');
    }
    tx.update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, link.userId))
      .run();
    tx.delete(sessions).where(eq(sessions.userId, link.userId)).run();
  });
}
