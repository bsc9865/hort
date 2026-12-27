import { z } from 'zod';
import { backupFrequencySchema } from './backup.js';

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => value === '' || /^https?:\/\/[^\s]+$/i.test(value), {
    error: 'Must be an http(s) URL',
  });

/** Backup files a person's own backup writes (and the only ones it ever deletes). */
export const USER_BACKUP_FILE_PATTERN = /^hort-export-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.json$/;

/**
 * Why a personal backup failed, for a translated message: the server could not be reached, did
 * not answer in time, is in a private network the administrator has not allowed, refused the
 * user name or password, answered with another HTTP error, or something else (see `error`).
 */
export const USER_BACKUP_FAILURE_REASONS = [
  'unreachable',
  'timeout',
  'private_address',
  'unauthorized',
  'http_status',
  'not_set_up',
  'other',
] as const;
export const userBackupFailureReasonSchema = z.enum(USER_BACKUP_FAILURE_REASONS);
export type UserBackupFailureReason = z.infer<typeof userBackupFailureReasonSchema>;

export const userBackupRunSchema = z
  .object({
    at: z.iso.datetime(),
    ok: z.boolean(),
    /** File name of the export (`hort-export-…json`). */
    file: z.string().nullable(),
    /** English error message when it failed (technical detail). */
    error: z.string().nullable(),
    /** Why it failed; null when it worked, or for runs before 1.16.3. */
    reason: userBackupFailureReasonSchema.nullable(),
    /** The HTTP status with `unauthorized` and `http_status`. */
    status: z.number().int().nullable(),
  })
  .meta({ id: 'UserBackupRun' });
export type UserBackupRun = z.infer<typeof userBackupRunSchema>;

/** A person's own backup to WebDAV (ADR 0093); the password is never returned. */
export const userBackupSchema = z
  .object({
    /** The administrator allows personal backups on this server. */
    allowed: z.boolean(),
    enabled: z.boolean(),
    /** WebDAV folder, e.g. https://cloud.example.org/remote.php/dav/files/ada/Hort */
    url: z.string(),
    username: z.string(),
    hasPassword: z.boolean(),
    frequency: backupFrequencySchema,
    /** Exports kept in the folder; older ones are deleted after a successful backup. */
    keep: z.number().int().min(1).max(90),
    lastRun: userBackupRunSchema.nullable(),
  })
  .meta({ id: 'UserBackup' });
export type UserBackup = z.infer<typeof userBackupSchema>;

/** Changing it: an omitted password stays, an empty one is removed. */
export const updateUserBackupSchema = z
  .object({
    enabled: z.boolean(),
    url: httpUrl,
    username: z.string().trim().max(500),
    password: z.string().max(500).optional(),
    frequency: backupFrequencySchema,
    keep: z.number().int().min(1).max(90),
  })
  .meta({ id: 'UpdateUserBackup' });
export type UpdateUserBackup = z.infer<typeof updateUserBackupSchema>;

/** Instance switch (administrators): may people set up their own backups? On by default. */
export const userBackupPolicySchema = z
  .object({ allowed: z.boolean() })
  .meta({ id: 'UserBackupPolicy' });
export type UserBackupPolicy = z.infer<typeof userBackupPolicySchema>;
