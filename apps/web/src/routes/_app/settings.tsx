import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { meQuery } from '../../api/auth.js';
import { Button } from '../../components/Button.js';
import { useLogout } from '../../lib/use-logout.js';
import { ApiTokensSection } from '../../components/ApiTokensSection.js';
import { TwoFactorSection } from '../../components/TwoFactorSection.js';
import { BackupSection } from '../../components/BackupSection.js';
import { WebhooksSection } from '../../components/WebhooksSection.js';
import { BookmarkletSection } from '../../components/BookmarkletSection.js';
import { InstallSection } from '../../components/InstallSection.js';
import { DesktopSection } from '../../components/DesktopSection.js';
import { SsoAdminSection } from '../../components/SsoSection.js';
import { SharingAdminSection } from '../../components/SharingAdminSection.js';
import { OfflineSection } from '../../components/OfflineSection.js';
import { SharedLinksSection } from '../../components/SharedLinksSection.js';
import { ExportSection } from '../../components/ExportSection.js';
import { ImportSection } from '../../components/ImportSection.js';
import { LanguageSwitcher } from '../../components/LanguageSwitcher.js';
import { ThemeSwitcher } from '../../components/ThemeSwitcher.js';
import { TrashSettings } from '../../components/TrashSettings.js';
import { LinkCheckSettings } from '../../components/LinkCheckSettings.js';
import { ArchiveSettings } from '../../components/ArchiveSettings.js';
import { AiAdminSection, AiPersonalSection } from '../../components/AiSection.js';
import { UsageSettings } from '../../components/UsageSettings.js';
import {
  InboxAddressSection,
  InboxAdminSection,
  MailAdminSection,
  NotificationSettings,
} from '../../components/MailSection.js';
import { AppearanceOptions, CustomCssEditor } from '../../components/AppearanceOptions.js';

export const Route = createFileRoute('/_app/settings')({ component: SettingsPage });

function SettingsPage() {
  const { t } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  const logout = useLogout();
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
        <AppearanceOptions />
        <LanguageSwitcher />
        <CustomCssEditor />
      </section>
      <DesktopSection />
      <InstallSection />
      <OfflineSection />
      <ImportSection />
      <ExportSection />
      <TrashSettings />
      <LinkCheckSettings />
      <UsageSettings />
      <NotificationSettings />
      <InboxAddressSection />
      <ArchiveSettings />
      <AiPersonalSection />
      <BookmarkletSection />
      <SharedLinksSection />
      <TwoFactorSection />
      <ApiTokensSection />
      <WebhooksSection />
      {user?.role === 'admin' ? (
        <section
          aria-labelledby="administration"
          className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-6"
        >
          <h2 id="administration" className="text-lg font-semibold">
            {t('admin.title')}
          </h2>
          <p className="text-sm text-muted">{t('admin.intro')}</p>
          <Link to="/admin" className="self-start text-sm underline">
            {t('admin.navLink')}
          </Link>
        </section>
      ) : null}
      {user?.role === 'admin' ? <BackupSection /> : null}
      {user?.role === 'admin' ? <AiAdminSection /> : null}
      {user?.role === 'admin' ? <MailAdminSection /> : null}
      {user?.role === 'admin' ? <SsoAdminSection /> : null}
      {user?.role === 'admin' ? <SharingAdminSection /> : null}
      {user?.role === 'admin' ? <InboxAdminSection /> : null}
      <section
        aria-labelledby="account"
        className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-6"
      >
        <h2 id="account" className="text-lg font-semibold">
          {t('pages.settings.account')}
        </h2>
        <p className="text-sm text-muted">{t('auth.signedInAs', { email: user?.email ?? '' })}</p>
        {/* On phones the header has no sign-out button; it lives here. */}
        <Button
          variant="secondary"
          className="self-start md:hidden"
          disabled={logout.isPending}
          onClick={() => {
            logout.mutate();
          }}
        >
          {t('auth.logout')}
        </Button>
      </section>
    </div>
  );
}
