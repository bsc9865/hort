import { createHash, randomBytes } from 'node:crypto';
import {
  and,
  eq,
  isNull,
  ne,
  recoveryCodes,
  sessions,
  sql,
  users,
  type Db,
  type DbExecutor,
  type UserRow,
} from '@hort/db';
import { RECOVERY_CODE_COUNT, type TwoFactorSetup, type TwoFactorStatus } from '@hort/shared';
import { renderSVG } from 'uqr';
import { AppError } from '../errors.js';
import { verifyPassword } from './password.js';
import { base32Encode, generateTotpSecret, otpauthUrl, verifyTotp } from './totp.js';

const hashCode = (code: string) => createHash('sha256').update(code).digest('hex');

export const isTwoFactorEnabled = (user: Pick<UserRow, 'totpEnabledAt' | 'totpSecret'>) =>
  user.totpEnabledAt !== null && user.totpSecret !== null;

async function assertPassword(user: UserRow, password: string) {
  if (!(await verifyPassword(user.passwordHash, password))) {
    // Only the password was asked for: `wrong_password` keeps the app from saying "email or
    // password".
    throw new AppError('INVALID_CREDENTIALS', 'Wrong password', [
      { path: ['password'], code: 'wrong_password' },
    ]);
  }
}

export function twoFactorStatus(db: Db, user: UserRow): TwoFactorStatus {
  if (!isTwoFactorEnabled(user)) return { enabled: false, recoveryCodesLeft: 0 };
  const left =
    db
      .select({ n: sql<number>`count(*)` })
      .from(recoveryCodes)
      .where(and(eq(recoveryCodes.userId, user.id), isNull(recoveryCodes.usedAt)))
      .get()?.n ?? 0;
  return { enabled: true, recoveryCodesLeft: left };
}

/** Step 1: a new secret (not active yet) and its QR code; needs the password. */
export async function beginTwoFactorSetup(
  db: Db,
  user: UserRow,
  password: string,
): Promise<TwoFactorSetup> {
  await assertPassword(user, password);
  if (isTwoFactorEnabled(user)) throw new AppError('CONFLICT', 'Two-factor sign-in is already on');
  const secret = generateTotpSecret();
  db.update(users)
    .set({ totpSecret: secret, totpEnabledAt: null, totpLastStep: null, updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .run();
  const url = otpauthUrl(secret, user.email);
  const svg = renderSVG(url, { border: 2 });
  return {
    secret,
    otpauthUrl: url,
    qrCode: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
  };
}

/** Ten codes like "k3j9q-x7m2p" (50 bits each); only their hashes are stored. */
function newRecoveryCodes(db: DbExecutor, userId: string, now: Date): string[] {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  db.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId)).run();
  db.insert(recoveryCodes)
    .values(
      codes.map((code) => ({
        userId,
        codeHash: hashCode(code.replace('-', '')),
        createdAt: now,
      })),
    )
    .run();
  return codes;
}

/**
 * Step 2: the first code from the app turns 2FA on. Returns the recovery codes (shown once)
 * and signs out every other session of the user.
 */
export function enableTwoFactor(
  db: Db,
  user: UserRow,
  code: string,
  currentSessionId: string | null,
  now = new Date(),
): string[] {
  if (isTwoFactorEnabled(user)) throw new AppError('CONFLICT', 'Two-factor sign-in is already on');
  if (!user.totpSecret) throw new AppError('CONFLICT', 'Start the setup first');
  const step = verifyTotp(user.totpSecret, code, now, null);
  if (step === null) throw new AppError('INVALID_TWO_FACTOR_CODE');
  return db.transaction((tx) => {
    tx.update(users)
      .set({ totpEnabledAt: now, totpLastStep: step, updatedAt: now })
      .where(eq(users.id, user.id))
      .run();
    tx.delete(sessions)
      .where(
        currentSessionId
          ? and(eq(sessions.userId, user.id), ne(sessions.id, currentSessionId))
          : eq(sessions.userId, user.id),
      )
      .run();
    return newRecoveryCodes(tx, user.id, now);
  });
}

/**
 * Checks an app code (each time step only once) or an unused recovery code (used up).
 * Returns false for anything else.
 */
export function verifySecondFactor(db: Db, user: UserRow, code: string, now = new Date()): boolean {
  if (!isTwoFactorEnabled(user) || !user.totpSecret) return false;
  if (/^\d{6}$/.test(code)) {
    const step = verifyTotp(user.totpSecret, code, now, user.totpLastStep);
    if (step === null) return false;
    // Conditional update: two parallel requests with the same code cannot both succeed.
    const updated = db
      .update(users)
      .set({ totpLastStep: step })
      .where(and(eq(users.id, user.id), sql`coalesce(${users.totpLastStep}, -1) < ${step}`))
      .run();
    return updated.changes === 1;
  }
  const used = db
    .update(recoveryCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(recoveryCodes.userId, user.id),
        eq(recoveryCodes.codeHash, hashCode(code)),
        isNull(recoveryCodes.usedAt),
      ),
    )
    .run();
  return used.changes === 1;
}

async function assertPasswordAndCode(db: Db, user: UserRow, password: string, code: string) {
  await assertPassword(user, password);
  if (!isTwoFactorEnabled(user)) throw new AppError('CONFLICT', 'Two-factor sign-in is off');
  if (!verifySecondFactor(db, user, code)) throw new AppError('INVALID_TWO_FACTOR_CODE');
}

export async function disableTwoFactor(db: Db, user: UserRow, password: string, code: string) {
  await assertPasswordAndCode(db, user, password, code);
  db.transaction((tx) => {
    tx.update(users)
      .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .run();
    tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id)).run();
  });
}

export async function regenerateRecoveryCodes(
  db: Db,
  user: UserRow,
  password: string,
  code: string,
): Promise<string[]> {
  await assertPasswordAndCode(db, user, password, code);
  return db.transaction((tx) => newRecoveryCodes(tx, user.id, new Date()));
}

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CHALLENGE_ATTEMPTS = 5;

/**
 * Pending sign-ins between password and second factor. In memory on purpose: they live five
 * minutes, and a restart only means signing in again.
 */
export class LoginChallenges {
  private readonly pending = new Map<
    string,
    { userId: string; expiresAt: number; attempts: number }
  >();

  create(userId: string, now = Date.now()): string {
    this.sweep(now);
    const token = randomBytes(32).toString('base64url');
    this.pending.set(hashCode(token), {
      userId,
      expiresAt: now + CHALLENGE_TTL_MS,
      attempts: 0,
    });
    return token;
  }

  /** The user of a live challenge; counts the attempt and drops it after too many. */
  attempt(token: string, now = Date.now()): string {
    const key = hashCode(token);
    const entry = this.pending.get(key);
    if (!entry || entry.expiresAt < now) {
      this.pending.delete(key);
      throw new AppError('TWO_FACTOR_EXPIRED');
    }
    entry.attempts += 1;
    if (entry.attempts > CHALLENGE_ATTEMPTS) {
      this.pending.delete(key);
      throw new AppError('TWO_FACTOR_EXPIRED', 'Too many wrong codes; sign in again');
    }
    return entry.userId;
  }

  finish(token: string): void {
    this.pending.delete(hashCode(token));
  }

  private sweep(now: number) {
    for (const [key, entry] of this.pending) if (entry.expiresAt < now) this.pending.delete(key);
  }
}
