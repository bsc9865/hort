import { eq, instanceSettings, userBackups, type Db, type DbExecutor } from '@hort/db';
import {
  type UserBackupFailureReason,
  userBackupFailureReasonSchema,
  USER_BACKUP_FILE_PATTERN,
  userBackupPolicySchema,
  type UpdateUserBackup,
  type UserBackup,
  type UserBackupPolicy,
} from '@hort/shared';
import { buildExport } from '../export/build.js';
import { FetchFailedError, safeFetch, UrlNotAllowedError } from '../fetch/safe-fetch.js';
import { parseWebDavListing } from '../backup/targets.js';

/** ADR 0093: people may set up their own backups unless the administrator switched it off. */
const POLICY_KEY = 'user-backups';
const DEFAULT_POLICY: UserBackupPolicy = { allowed: true };
const DAY_MS = 24 * 60 * 60 * 1000;
/** Exports are text; a generous ceiling for answers we read (listings, errors). */
const MAX_ANSWER = 2 * 1024 * 1024;

type Row = typeof userBackups.$inferSelect;

export function loadUserBackupPolicy(db: DbExecutor): UserBackupPolicy {
  const value = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, POLICY_KEY))
    .get()?.value;
  const parsed = userBackupPolicySchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_POLICY;
}

export function saveUserBackupPolicy(db: DbExecutor, policy: UserBackupPolicy): UserBackupPolicy {
  db.insert(instanceSettings)
    .values({ key: POLICY_KEY, value: policy })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value: policy, updatedAt: new Date() },
    })
    .run();
  return policy;
}

function rowOf(db: DbExecutor, userId: string): Row | undefined {
  return db.select().from(userBackups).where(eq(userBackups.userId, userId)).get();
}

export function toApi(db: DbExecutor, userId: string): UserBackup {
  const row = rowOf(db, userId);
  return {
    allowed: loadUserBackupPolicy(db).allowed,
    enabled: row?.enabled ?? false,
    url: row?.url ?? '',
    username: row?.username ?? '',
    hasPassword: (row?.password ?? '') !== '',
    frequency: row?.frequency ?? 'daily',
    keep: row?.keep ?? 7,
    lastRun:
      row?.lastRunAt == null
        ? null
        : {
            at: row.lastRunAt.toISOString(),
            ok: row.lastOk ?? false,
            file: row.lastFile ?? null,
            error: row.lastError ?? null,
            reason: parseReason(row.lastReason),
            status: row.lastStatus ?? null,
          },
  };
}

export function saveUserBackup(db: DbExecutor, userId: string, update: UpdateUserBackup) {
  const current = rowOf(db, userId);
  const values = {
    enabled: update.enabled,
    url: update.url,
    username: update.username,
    password: update.password ?? current?.password ?? '',
    frequency: update.frequency,
    keep: update.keep,
    updatedAt: new Date(),
  };
  db.insert(userBackups)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userBackups.userId, set: values })
    .run();
}

/** Due when switched on, set up, allowed – and the last run is a day (or week) ago. */
export function isUserBackupDue(row: Row, now: Date): boolean {
  if (!row.enabled || row.url === '') return false;
  if (!row.lastRunAt) return true;
  const every = row.frequency === 'weekly' ? 7 * DAY_MS : DAY_MS;
  return now.getTime() - row.lastRunAt.getTime() >= every;
}

export function dueUserBackups(db: Db, now = new Date()): string[] {
  if (!loadUserBackupPolicy(db).allowed) return [];
  return db
    .select()
    .from(userBackups)
    .all()
    .filter((row) => isUserBackupDue(row, now))
    .map((row) => row.userId);
}

export const userBackupFileName = (now: Date) =>
  `hort-export-${now.toISOString().slice(0, 19).replace(/:/g, '-')}Z.json`;

interface RunDeps {
  db: Db;
  version: string;
  /** The SSRF policy: private addresses only when the administrator allows them (ADR 0093). */
  isAllowedAddress?: ((address: string) => boolean) | undefined;
  now?: Date;
}

interface Failure {
  reason: UserBackupFailureReason;
  status: number | null;
}

/** The WebDAV server answered, but with an error status. */
class BackupHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function failureOf(error: unknown): Failure {
  if (error instanceof UrlNotAllowedError) return { reason: 'private_address', status: null };
  if (error instanceof BackupHttpError) {
    const denied = error.status === 401 || error.status === 403;
    return { reason: denied ? 'unauthorized' : 'http_status', status: error.status };
  }
  if (error instanceof FetchFailedError) {
    if (error.kind === 'network') return { reason: 'unreachable', status: null };
    if (error.kind === 'timeout') return { reason: 'timeout', status: null };
  }
  return { reason: 'other', status: null };
}

function parseReason(value: string | null | undefined): UserBackupFailureReason | null {
  const parsed = userBackupFailureReasonSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Writes the person's JSON export to their WebDAV folder and prunes old exports there. */
export async function runUserBackup(
  deps: RunDeps,
  userId: string,
): Promise<{ ok: true; file: string } | ({ ok: false; error: string } & Failure)> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const row = rowOf(db, userId);
  if (!row || row.url === '')
    return { ok: false, error: 'No backup folder set up', reason: 'not_set_up', status: null };
  const base = row.url.endsWith('/') ? row.url : `${row.url}/`;
  const auth =
    row.username || row.password
      ? {
          authorization: `Basic ${Buffer.from(`${row.username}:${row.password}`).toString('base64')}`,
        }
      : {};
  const call = (
    method: 'MKCOL' | 'PUT' | 'PROPFIND' | 'DELETE',
    url: string,
    extra: { body?: Buffer; headers?: Record<string, string> } = {},
  ) =>
    safeFetch(url, {
      method,
      maxBytes: MAX_ANSWER,
      timeoutMs: 5 * 60 * 1000,
      // Redirects could lead elsewhere with the password: refused.
      maxRedirects: 0,
      allowErrorStatus: true,
      accept: '*/*',
      headers: { ...auth, ...extra.headers },
      ...(extra.body ? { body: extra.body } : {}),
      ...(deps.isAllowedAddress ? { isAllowedAddress: deps.isAllowedAddress } : {}),
    });
  const fail = (what: string, status: number) =>
    new BackupHttpError(`${what} failed: HTTP ${String(status)}`, status);
  let result: { ok: true; file: string } | ({ ok: false; error: string } & Failure);
  try {
    const mkcol = await call('MKCOL', base);
    // 405: the folder exists already.
    if (mkcol.status >= 400 && mkcol.status !== 405)
      throw fail('Creating the folder', mkcol.status);
    const file = userBackupFileName(now);
    const body = Buffer.from(JSON.stringify(buildExport(db, userId, deps.version)));
    const put = await call('PUT', base + encodeURIComponent(file), {
      body,
      headers: { 'content-type': 'application/json' },
    });
    if (put.status >= 300) throw fail('Uploading the export', put.status);
    const listing = await call('PROPFIND', base, {
      headers: { depth: '1', 'content-type': 'application/xml' },
      body: Buffer.from(
        '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getcontentlength/></d:prop></d:propfind>',
      ),
    });
    if (listing.status < 300) {
      const old = parseWebDavListing(listing.body.toString('utf8'), USER_BACKUP_FILE_PATTERN)
        .map((entry) => entry.name)
        .sort()
        .reverse()
        .slice(row.keep);
      for (const name of old) await call('DELETE', base + encodeURIComponent(name));
    }
    result = { ok: true, file };
  } catch (error) {
    const message =
      error instanceof UrlNotAllowedError
        ? 'The address is in a private network; the administrator has not allowed that'
        : error instanceof FetchFailedError || error instanceof Error
          ? error.message
          : String(error);
    result = { ok: false, error: message, ...failureOf(error) };
  }
  db.update(userBackups)
    .set({
      lastRunAt: now,
      lastOk: result.ok,
      lastFile: result.ok ? result.file : null,
      lastError: result.ok ? null : result.error,
      lastReason: result.ok ? null : result.reason,
      lastStatus: result.ok ? null : result.status,
    })
    .where(eq(userBackups.userId, userId))
    .run();
  return result;
}
