import { z } from 'zod';

/** Locales the UI and API messages are available in. */
export const SUPPORTED_LOCALES = ['de', 'en'] as const;
export const DEFAULT_LOCALE = 'en' satisfies Locale;

export const localeSchema = z.enum(SUPPORTED_LOCALES);
export type Locale = z.infer<typeof localeSchema>;

export function isLocale(value: unknown): value is Locale {
  return localeSchema.safeParse(value).success;
}
