import { z } from 'zod';

/** Days after which trashed bookmarks are deleted for good; 0 = never. */
export const TRASH_RETENTION_DEFAULT_DAYS = 30;
export const TRASH_RETENTION_MAX_DAYS = 3650;

/**
 * Per-user settings stored on the server (users.settings JSON). Unknown keys in the stored JSON
 * are kept but not exposed; missing keys fall back to their defaults.
 */
export const userSettingsSchema = z
  .object({
    trashRetentionDays: z
      .number()
      .int()
      .min(0)
      .max(TRASH_RETENTION_MAX_DAYS)
      .default(TRASH_RETENTION_DEFAULT_DAYS),
    /** Check saved links for dead pages in the background (ADR 0029). */
    linkCheckEnabled: z.boolean().default(true),
  })
  .meta({ id: 'UserSettings' });
export type UserSettings = z.infer<typeof userSettingsSchema>;

export const updateUserSettingsSchema = z
  .object({
    trashRetentionDays: z.number().int().min(0).max(TRASH_RETENTION_MAX_DAYS).optional(),
    linkCheckEnabled: z.boolean().optional(),
  })
  .strict()
  .meta({ id: 'UpdateUserSettingsRequest' });
export type UpdateUserSettingsRequest = z.infer<typeof updateUserSettingsSchema>;

/** Reads settings from the stored JSON, ignoring invalid values (they fall back to defaults). */
export function parseUserSettings(stored: unknown): UserSettings {
  const source = typeof stored === 'object' && stored !== null ? stored : {};
  const result: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(userSettingsSchema.shape)) {
    const parsed = field.safeParse((source as Record<string, unknown>)[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return userSettingsSchema.parse(result);
}

export const emptyTrashResponseSchema = z
  .object({ deleted: z.number().int().nonnegative() })
  .meta({ id: 'EmptyTrashResponse' });
export type EmptyTrashResponse = z.infer<typeof emptyTrashResponseSchema>;
