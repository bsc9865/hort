import { DEFAULT_LOCALE, DEFAULT_NAMESPACE, resources, type Messages } from '@hort/i18n';
import type { Locale } from '@hort/shared';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { detectLocale, storeLocale } from './lib/locale.js';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: typeof DEFAULT_NAMESPACE;
    resources: { translation: Messages };
  }
}

export function initI18n(locale: Locale = detectLocale()) {
  document.documentElement.lang = locale;
  return i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    defaultNS: DEFAULT_NAMESPACE,
    interpolation: { escapeValue: false }, // React escapes already
    returnNull: false,
  });
}

export async function changeLocale(locale: Locale): Promise<void> {
  storeLocale(locale);
  document.documentElement.lang = locale;
  await i18n.changeLanguage(locale);
}

export { i18n };
