import { DEFAULT_LOCALE, SUPPORTED_LOCALES, isLocale, type Locale } from '@hort/shared';
import de from './locales/de.json' with { type: 'json' };
import en from './locales/en.json' with { type: 'json' };

/** English is the reference catalog; every other locale must have the same keys. */
export type Messages = typeof en;

export const resources = {
  de: { translation: de },
  en: { translation: en },
} as const satisfies Record<Locale, { translation: Messages }>;

/** i18next namespace used by all apps. */
export const DEFAULT_NAMESPACE = 'translation';

/**
 * Picks the best supported locale from an HTTP `Accept-Language` header
 * (or `navigator.languages` joined with commas). Falls back to the default locale.
 */
export function resolveLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;

  const candidates = acceptLanguage
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const q = qParam ? Number.parseFloat(qParam.slice(2)) : 1;
      return { base: tag.toLowerCase().split('-')[0], q: Number.isNaN(q) ? 0 : q, index };
    })
    .filter((c) => c.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  return candidates.map((c) => c.base).find(isLocale) ?? DEFAULT_LOCALE;
}

export { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale };
