import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { eq, instanceSettings, users, type Db, type DbExecutor } from '@hort/db';
import {
  BACKUP_FILE_PATTERN,
  backupRunSchema,
  updateBackupSettingsSchema,
  type BackupRun,
  type BackupSettings,
  type BackupStatus,
  type UpdateBackupSettings,
} from '@hort/shared';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { buildExport } from '../export/build.js';
import {
  BackupTargetError,
  localStore,
  s3Store,
  webdavStore,
  type BackupStore,
} from './targets.js';
import { UploadStore } from '../uploads/store.js';
import { ZipFileWriter } from './zip-writer.js';

const SETTINGS_KEY = 'backup';
const LAST_RUN_KEY = 'backupLastRun';

/** Stored settings: like the update request, but with the secrets and when they were saved. */
const storedSchema = updateBackupSettingsSchema.extend({
  webdav: updateBackupSettingsSchema.shape.webdav.extend({ password: z.string().default('') }),
  s3: updateBackupSettingsSchema.shape.s3.extend({ secretAccessKey: z.string().default('') }),
  /** Slots before this time are not "missed": turning backups on does not start one at once. */
  savedAt: z.number().default(0),
});
export type StoredBackupSettings = z.infer<typeof storedSchema>;

export const DEFAULT_BACKUP_SETTINGS: StoredBackupSettings = {
  enabled: false,
  frequency: 'daily',
  hour: 3,
  weekday: 0,
  keep: 7,
  target: 'local',
  local: { path: '' },
  webdav: { url: '', username: '', password: '' },
  s3: {
    endpoint: '',
    region: '',
    bucket: '',
    prefix: '',
    accessKeyId: '',
    secretAccessKey: '',
    pathStyle: true,
  },
  savedAt: 0,
};

function readSetting(db: DbExecutor, key: string): unknown {
  return db.select().from(instanceSettings).where(eq(instanceSettings.key, key)).get()?.value;
}

function writeSetting(db: DbExecutor, key: string, value: unknown) {
  db.insert(instanceSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: instanceSettings.key, set: { value, updatedAt: new Date() } })
    .run();
}

export function loadBackupSettings(db: DbExecutor): StoredBackupSettings {
  const parsed = storedSchema.safeParse(readSetting(db, SETTINGS_KEY));
  return parsed.success ? parsed.data : DEFAULT_BACKUP_SETTINGS;
}

export function toApiSettings(stored: StoredBackupSettings): BackupSettings {
  const { webdav, s3, savedAt: _savedAt, ...rest } = stored;
  const { password, ...webdavRest } = webdav;
  const { secretAccessKey, ...s3Rest } = s3;
  return {
    ...rest,
    webdav: { ...webdavRest, hasPassword: password !== '' },
    s3: { ...s3Rest, hasSecretAccessKey: secretAccessKey !== '' },
  };
}

/** Saves settings; omitted secrets are kept, empty ones removed. Checks the chosen target. */
export function saveBackupSettings(
  db: DbExecutor,
  update: UpdateBackupSettings,
  now = new Date(),
): StoredBackupSettings {
  const current = loadBackupSettings(db);
  const next: StoredBackupSettings = {
    ...update,
    webdav: { ...update.webdav, password: update.webdav.password ?? current.webdav.password },
    s3: {
      ...update.s3,
      secretAccessKey: update.s3.secretAccessKey ?? current.s3.secretAccessKey,
    },
    savedAt: now.getTime(),
  };
  const missing: string[][] = [];
  if (next.local.path !== '' && !isAbsolute(next.local.path)) missing.push(['local', 'path']);
  if (next.target === 'webdav' && next.webdav.url === '') missing.push(['webdav', 'url']);
  if (next.target === 's3') {
    for (const field of ['endpoint', 'bucket', 'accessKeyId', 'secretAccessKey'] as const) {
      if (next.s3[field] === '') missing.push(['s3', field]);
    }
  }
  if (missing.length > 0) {
    throw new AppError(
      'VALIDATION_FAILED',
      'Backup target incomplete',
      missing.map((path) => ({ path, code: path[1] === 'path' ? 'not_absolute' : 'required' })),
    );
  }
  writeSetting(db, SETTINGS_KEY, next);
  return next;
}

export function lastBackupRun(db: DbExecutor): BackupRun | null {
  const parsed = backupRunSchema.safeParse(readSetting(db, LAST_RUN_KEY));
  return parsed.success ? parsed.data : null;
}

/** The latest scheduled time at or before `now` (server time zone), or null if none yet. */
function latestSlot(settings: StoredBackupSettings, now: Date): Date {
  const slot = new Date(now);
  slot.setMinutes(0, 0, 0);
  slot.setHours(settings.hour);
  if (slot > now) slot.setDate(slot.getDate() - 1);
  if (settings.frequency === 'weekly') {
    while (slot.getDay() !== settings.weekday) slot.setDate(slot.getDate() - 1);
  }
  return slot;
}

function nextSlot(settings: StoredBackupSettings, now: Date): Date {
  const slot = latestSlot(settings, now);
  slot.setDate(slot.getDate() + (settings.frequency === 'weekly' ? 7 : 1));
  return slot;
}

/** A scheduled backup is due when its slot passed after the settings were saved and the last run. */
export function isBackupDue(
  settings: StoredBackupSettings,
  lastRun: BackupRun | null,
  now = new Date(),
): boolean {
  if (!settings.enabled) return false;
  const slot = latestSlot(settings, now).getTime();
  const last = lastRun ? Date.parse(lastRun.startedAt) : 0;
  return slot > settings.savedAt && slot > last;
}

export function nextBackupAt(
  settings: StoredBackupSettings,
  lastRun: BackupRun | null,
  now = new Date(),
): Date | null {
  if (!settings.enabled) return null;
  return isBackupDue(settings, lastRun, now) ? now : nextSlot(settings, now);
}

export interface BackupDeps {
  db: Db;
  dataDir: string;
  version: string;
}

const defaultDir = (dataDir: string) => join(dataDir, 'backups');

export function storeFor(settings: StoredBackupSettings, dataDir: string): BackupStore {
  switch (settings.target) {
    case 'local':
      return localStore(settings.local.path || defaultDir(dataDir));
    case 'webdav':
      return webdavStore(settings.webdav);
    case 's3':
      return s3Store(settings.s3);
  }
}

/** `hort-backup-2026-11-27T03-00-00Z.zip` – sortable, UTC. */
export const backupFileName = (date: Date) =>
  `hort-backup-${date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/:/g, '-')}.zip`;

/** Upload time from the file name (all targets name files the same way). */
export const backupFileDate = (name: string) =>
  new Date(
    name
      .replace(/^hort-backup-/, '')
      .replace(/\.zip$/, '')
      .replace(/T(\d{2})-(\d{2})-(\d{2})Z/, 'T$1:$2:$3Z'),
  );

const README = `Hort backup

hort.db          the complete SQLite database (all users, settings, search index)
exports/*.json   one JSON export per user (Settings -> Import on any Hort instance)

uploads/**       your uploaded files (DATA_DIR/uploads)

Archived page copies (DATA_DIR/archive) and images (DATA_DIR/assets) are not included;
back up the data volume for them.

Restore everything: stop Hort, replace DATA_DIR/hort.db with hort.db from this archive
(delete hort.db-wal and hort.db-shm next to it), copy the uploads folder to DATA_DIR/uploads,
start Hort.
`;

/**
 * Writes one backup – a consistent database snapshot plus a JSON export per user – to the
 * configured target and deletes the oldest backups beyond `keep`. Records the outcome.
 */
export async function runBackup(deps: BackupDeps, now = new Date()): Promise<BackupRun> {
  const settings = loadBackupSettings(deps.db);
  const tmp = join(deps.dataDir, 'backups', '.tmp', String(now.getTime()));
  const name = backupFileName(now);
  const run: BackupRun = {
    startedAt: now.toISOString(),
    finishedAt: null,
    ok: false,
    target: settings.target,
    file: name,
    size: null,
    error: null,
  };
  writeSetting(deps.db, LAST_RUN_KEY, run);
  let zip: ZipFileWriter | null = null;
  try {
    await mkdir(tmp, { recursive: true });
    const snapshot = join(tmp, 'hort.db');
    // SQLite's online backup: consistent while the app keeps writing.
    await deps.db.$client.backup(snapshot);
    const archive = join(tmp, name);
    zip = new ZipFileWriter(archive);
    await zip.addBuffer('README.txt', Buffer.from(README));
    await zip.addBuffer(
      'manifest.json',
      Buffer.from(
        JSON.stringify(
          { format: 'hort-backup', version: 1, app: deps.version, createdAt: run.startedAt },
          null,
          2,
        ),
      ),
    );
    await zip.addFile('hort.db', snapshot);
    // Uploads are the only files that cannot be fetched again (ADR 0060).
    const uploads = new UploadStore(join(deps.dataDir, 'uploads'));
    for (const id of uploads.list()) {
      await zip.addFile(`uploads/${id.slice(0, 2)}/${id}`, uploads.path(id));
    }
    for (const user of deps.db.select({ id: users.id, email: users.email }).from(users).all()) {
      const data = buildExport(deps.db, user.id, deps.version);
      const file = user.email.replace(/[^a-z0-9@._-]/gi, '_');
      await zip.addBuffer(`exports/${file}.json`, Buffer.from(JSON.stringify(data)));
    }
    const size = await zip.finish();
    zip = null;

    const store = storeFor(settings, deps.dataDir);
    await store.put(name, archive, size);
    const old = (await store.list())
      .map((file) => file.name)
      .filter((file) => file !== name)
      .sort()
      .reverse()
      .slice(Math.max(0, settings.keep - 1));
    for (const file of old) await store.remove(file);

    Object.assign(run, { ok: true, size, finishedAt: new Date().toISOString() });
  } catch (error) {
    zip?.abort();
    Object.assign(run, {
      ok: false,
      file: null,
      finishedAt: new Date().toISOString(),
      error:
        error instanceof BackupTargetError || error instanceof Error
          ? error.message
          : String(error),
    });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  writeSetting(deps.db, LAST_RUN_KEY, run);
  return run;
}

/** Backups in the local folder, newest first (for the status page and downloads). */
export async function localBackups(settings: StoredBackupSettings, dataDir: string) {
  if (settings.target !== 'local') return [];
  const dir = settings.local.path || defaultDir(dataDir);
  try {
    const names = (await readdir(dir)).filter((file) => BACKUP_FILE_PATTERN.test(file));
    const files = await Promise.all(
      names.map(async (file) => ({
        name: file,
        size: (await stat(join(dir, file))).size,
        createdAt: backupFileDate(file).toISOString(),
      })),
    );
    return files.sort((a, b) => b.name.localeCompare(a.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export function localBackupPath(settings: StoredBackupSettings, dataDir: string, name: string) {
  if (settings.target !== 'local' || !BACKUP_FILE_PATTERN.test(name)) return null;
  return join(settings.local.path || defaultDir(dataDir), name);
}

export async function backupStatus(
  deps: BackupDeps,
  running: boolean,
  now = new Date(),
): Promise<BackupStatus> {
  const settings = loadBackupSettings(deps.db);
  const lastRun = lastBackupRun(deps.db);
  return {
    settings: toApiSettings(settings),
    lastRun,
    nextRunAt: nextBackupAt(settings, lastRun, now)?.toISOString() ?? null,
    running,
    localFiles: await localBackups(settings, deps.dataDir),
  };
}
