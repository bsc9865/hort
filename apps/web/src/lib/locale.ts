import { resolveLocale } from '@hort/i18n';
import { isLocale, type Locale } from '@hort/shared';
import { readStorage, writeStorage } from './storage.js';

export const LOCALE_STORAGE_KEY = 'hort.locale';

/** Stored choice first, then the browser languages, then the default locale. */
export function detectLocale(
  stored: string | null = readStorage(LOCALE_STORAGE_KEY),
  browserLanguages: readonly string[] = globalThis.navigator.languages,
): Locale {
  if (isLocale(stored)) return stored;
  return resolveLocale(browserLanguages.join(','));
}

export function storeLocale(locale: Locale): void {
  writeStorage(LOCALE_STORAGE_KEY, locale);
}
