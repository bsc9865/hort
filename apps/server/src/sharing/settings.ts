import { eq, instanceSettings, type DbExecutor } from '@hort/db';
import { sharingSettingsSchema, type SharingSettings } from '@hort/shared';

/** Instance-wide switches for public links and feeds (ADR 0082); both on by default. */
const KEY = 'sharing';
export const DEFAULT_SHARING: SharingSettings = { publicLinks: true, publicFeeds: true };

export function loadSharingSettings(db: DbExecutor): SharingSettings {
  const value = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, KEY))
    .get()?.value;
  const parsed = sharingSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_SHARING;
}

export function saveSharingSettings(db: DbExecutor, settings: SharingSettings): SharingSettings {
  db.insert(instanceSettings)
    .values({ key: KEY, value: settings })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value: settings, updatedAt: new Date() },
    })
    .run();
  return settings;
}
