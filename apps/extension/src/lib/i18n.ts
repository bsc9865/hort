import {
  DEFAULT_LOCALE,
  DEFAULT_NAMESPACE,
  resolveLocale,
  resources,
  type Messages,
} from '@hort/i18n';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: typeof DEFAULT_NAMESPACE;
    resources: { translation: Messages };
  }
}

/** Same catalogs as the web app; the language follows the browser. */
export function initI18n(languages: readonly string[] = navigator.languages) {
  const locale = resolveLocale(languages.join(','));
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
