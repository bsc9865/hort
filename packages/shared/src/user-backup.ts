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

export const userBackupRunSchema = z
  .object({
    at: z.iso.datetime(),
    ok: z.boolean(),
    /** File name of the export (`hort-export-…json`). */
    file: z.string().nullable(),
    /** English error message when it failed. */
    error: z.string().nullable(),
  })
  .meta({ id: 'UserBackupRun' });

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
