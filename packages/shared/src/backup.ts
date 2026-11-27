import { z } from 'zod';

/** Where automatic backups go (ADR 0039). */
export const BACKUP_TARGETS = ['local', 'webdav', 's3'] as const;
export const backupTargetSchema = z.enum(BACKUP_TARGETS);
export type BackupTarget = z.infer<typeof backupTargetSchema>;

export const BACKUP_FREQUENCIES = ['daily', 'weekly'] as const;
export const backupFrequencySchema = z.enum(BACKUP_FREQUENCIES);

const shortText = z.string().trim().max(500);
const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => value === '' || /^https?:\/\/[^\s]+$/i.test(value), {
    error: 'Must be an http(s) URL',
  });

const schedule = {
  enabled: z.boolean(),
  frequency: backupFrequencySchema,
  /** Hour of the day in the server's time zone (TZ). */
  hour: z.number().int().min(0).max(23),
  /** For weekly backups: 0 = Sunday … 6 = Saturday. */
  weekday: z.number().int().min(0).max(6),
  /** Backups kept at the target; older ones are deleted after a successful backup. */
  keep: z.number().int().min(1).max(365),
  target: backupTargetSchema,
};

/** Backup settings as the API shows them: secrets are never returned, only whether they are set. */
export const backupSettingsSchema = z
  .object({
    ...schedule,
    local: z.object({
      /** Absolute folder; empty means DATA_DIR/backups. */
      path: shortText,
    }),
    webdav: z.object({ url: httpUrl, username: shortText, hasPassword: z.boolean() }),
    s3: z.object({
      /** e.g. https://s3.eu-central-1.amazonaws.com or a MinIO/Garage URL. */
      endpoint: httpUrl,
      region: shortText,
      bucket: shortText,
      /** Key prefix ("folder") inside the bucket. */
      prefix: shortText,
      accessKeyId: shortText,
      hasSecretAccessKey: z.boolean(),
      /** Path-style URLs (https://host/bucket/key) – needed by most self-hosted S3 servers. */
      pathStyle: z.boolean(),
    }),
  })
  .meta({ id: 'BackupSettings' });
export type BackupSettings = z.infer<typeof backupSettingsSchema>;

/** Changing settings: omitted secrets stay as they are, an empty string removes them. */
export const updateBackupSettingsSchema = z
  .object({
    ...schedule,
    local: z.object({ path: shortText }),
    webdav: z.object({
      url: httpUrl,
      username: shortText,
      password: z.string().max(500).optional(),
    }),
    s3: z.object({
      endpoint: httpUrl,
      region: shortText,
      bucket: shortText,
      prefix: shortText,
      accessKeyId: shortText,
      secretAccessKey: z.string().max(500).optional(),
      pathStyle: z.boolean(),
    }),
  })
  .meta({ id: 'UpdateBackupSettings' });
export type UpdateBackupSettings = z.infer<typeof updateBackupSettingsSchema>;

export const backupRunSchema = z
  .object({
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    ok: z.boolean(),
    target: backupTargetSchema,
    /** File name of the backup (`hort-backup-…zip`). */
    file: z.string().nullable(),
    size: z.number().int().min(0).nullable(),
    /** English error message when the backup failed. */
    error: z.string().nullable(),
  })
  .meta({ id: 'BackupRun' });
export type BackupRun = z.infer<typeof backupRunSchema>;

export const backupFileSchema = z
  .object({ name: z.string(), size: z.number().int().min(0), createdAt: z.iso.datetime() })
  .meta({ id: 'BackupFile' });
export type BackupFile = z.infer<typeof backupFileSchema>;

export const backupStatusSchema = z
  .object({
    settings: backupSettingsSchema,
    lastRun: backupRunSchema.nullable(),
    /** Next scheduled backup; null when automatic backups are off. */
    nextRunAt: z.iso.datetime().nullable(),
    running: z.boolean(),
    /** Backups in the local folder (empty for other targets). */
    localFiles: z.array(backupFileSchema),
  })
  .meta({ id: 'BackupStatus' });
export type BackupStatus = z.infer<typeof backupStatusSchema>;

/** Backup file names: created by Hort, safe as a path segment. */
export const BACKUP_FILE_PATTERN = /^hort-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.zip$/;
