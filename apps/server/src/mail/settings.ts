import { eq, instanceSettings, type DbExecutor } from '@hort/db';
import { mailSecuritySchema, type MailSettings, type UpdateMailSettings } from '@hort/shared';
import { z } from 'zod';
import { AppError } from '../errors.js';

const KEY = 'mail';

const storedSchema = z.object({
  enabled: z.boolean(),
  host: z.string(),
  port: z.number().int(),
  security: mailSecuritySchema,
  username: z.string(),
  password: z.string(),
  from: z.string(),
});
export type StoredMailSettings = z.infer<typeof storedSchema>;

export const DEFAULT_MAIL_SETTINGS: StoredMailSettings = {
  enabled: false,
  host: '',
  port: 587,
  security: 'starttls',
  username: '',
  password: '',
  from: '',
};

export function loadMailSettings(db: DbExecutor): StoredMailSettings {
  const value = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, KEY))
    .get()?.value;
  const parsed = storedSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_MAIL_SETTINGS;
}

export function toApiMailSettings(stored: StoredMailSettings): MailSettings {
  const { password, ...rest } = stored;
  return { ...rest, hasPassword: password !== '' };
}

/** Saves the settings; an omitted password is kept. Switching on needs a host and a sender. */
export function saveMailSettings(db: DbExecutor, update: UpdateMailSettings): StoredMailSettings {
  const current = loadMailSettings(db);
  const next: StoredMailSettings = { ...update, password: update.password ?? current.password };
  if (next.enabled) {
    const missing = [
      ...(next.host === '' ? [['host']] : []),
      ...(next.from === '' ? [['from']] : []),
    ];
    if (missing.length > 0) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Server and sender are needed to switch e-mail on',
        missing.map((path) => ({ path, code: 'required' })),
      );
    }
  }
  db.insert(instanceSettings)
    .values({ key: KEY, value: next })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value: next, updatedAt: new Date() },
    })
    .run();
  return next;
}

export const mailEnabled = (db: DbExecutor) => {
  const settings = loadMailSettings(db);
  return settings.enabled && settings.host !== '' && settings.from !== '';
};
