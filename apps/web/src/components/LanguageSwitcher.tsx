import { SUPPORTED_LOCALES, isLocale } from '@hort/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { changeLocale } from '../i18n.js';
import { useChooseLocale } from '../lib/use-choose-locale.js';

/** `saveToAccount`: signed in – the choice is stored in the account too (not on sign-in pages). */
export function LanguageSwitcher({
  compact = false,
  saveToAccount = false,
}: {
  compact?: boolean;
  saveToAccount?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const choose = useChooseLocale();
  return (
    <div className={compact ? 'flex items-center gap-2' : 'flex flex-col gap-1'}>
      <label htmlFor={id} className={compact ? 'sr-only' : 'text-sm font-medium'}>
        {t('language.label')}
      </label>
      <select
        id={id}
        value={i18n.language}
        onChange={(event) => {
          const { value } = event.target;
          if (!isLocale(value)) return;
          if (saveToAccount) choose(value);
          else void changeLocale(value);
        }}
        className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
      >
        {SUPPORTED_LOCALES.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {t(`language.${locale}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
