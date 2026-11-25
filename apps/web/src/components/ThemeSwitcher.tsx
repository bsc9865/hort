import { useTranslation } from 'react-i18next';
import { THEMES, setTheme, useTheme } from '../lib/theme.js';

export function ThemeSwitcher() {
  const { t } = useTranslation();
  const current = useTheme();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t('theme.label')}</legend>
      <div className="flex gap-4">
        {THEMES.map((theme) => (
          <label key={theme} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="theme"
              value={theme}
              checked={current === theme}
              onChange={() => {
                setTheme(theme);
              }}
            />
            {t(`theme.${theme}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
