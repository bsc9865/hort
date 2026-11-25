import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { meQuery } from '../../api/auth.js';
import { ApiTokensSection } from '../../components/ApiTokensSection.js';
import { BookmarkletSection } from '../../components/BookmarkletSection.js';
import { ExportSection } from '../../components/ExportSection.js';
import { ImportSection } from '../../components/ImportSection.js';
import { LanguageSwitcher } from '../../components/LanguageSwitcher.js';
import { ThemeSwitcher } from '../../components/ThemeSwitcher.js';
import { TrashSettings } from '../../components/TrashSettings.js';

export const Route = createFileRoute('/_app/settings')({ component: SettingsPage });

function SettingsPage() {
  const { t } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  return (
    <div className="flex max-w-xl flex-col gap-8">
      <h1 className="text-2xl font-semibold">{t('pages.settings.title')}</h1>
      <section
        aria-labelledby="appearance"
        className="flex flex-col gap-6 rounded-xl border border-border bg-surface p-6"
      >
        <h2 id="appearance" className="text-lg font-semibold">
          {t('pages.settings.appearance')}
        </h2>
        <ThemeSwitcher />
        <LanguageSwitcher />
      </section>
      <ImportSection />
      <ExportSection />
      <TrashSettings />
      <BookmarkletSection />
      <ApiTokensSection />
      <section
        aria-labelledby="account"
        className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-6"
      >
        <h2 id="account" className="text-lg font-semibold">
          {t('pages.settings.account')}
        </h2>
        <p className="text-sm text-muted">{t('auth.signedInAs', { email: user?.email ?? '' })}</p>
      </section>
    </div>
  );
}
