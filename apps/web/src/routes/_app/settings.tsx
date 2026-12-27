import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { aiStatusQuery } from '../../api/ai.js';
import { authStatusQuery, meQuery } from '../../api/auth.js';
import { ExtensionSection } from '../../components/ExtensionSection.js';
import { NotSetUp } from '../../components/NotSetUp.js';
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
import { SubscriptionsSection } from '../../components/SubscriptionsSection.js';
import { UserBackupAdminSection, UserBackupSection } from '../../components/UserBackupSection.js';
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
  myInboxQuery,
  NotificationSettings,
} from '../../components/MailSection.js';
import { AppearanceOptions, CustomCssEditor } from '../../components/AppearanceOptions.js';
import { HelpButton } from '../../help/HelpButton.js';

/**
 * Settings in categories (ADR 0090): a list on the left (on phones an overview first), the
 * chosen category on the right. The category is in the URL (`?section=`); old links to a
 * section anchor (`/settings#import`) open its category.
 */
export const SECTIONS = [
  'appearance',
  'bookmarks',
  'data',
  'notifications',
  'ai',
  'apps',
  'sharing',
  'security',
  'account',
  'admin',
] as const;
export type SettingsSection = (typeof SECTIONS)[number];

/** Anchors of single settings (command palette, older links) → their category. */
export const SECTION_OF_ANCHOR: Record<string, SettingsSection> = {
  import: 'data',
  export: 'data',
  bookmarklet: 'apps',
  extension: 'apps',
  install: 'apps',
  'api-tokens': 'security',
  'shared-links': 'sharing',
  'trash-settings': 'bookmarks',
  'link-check': 'bookmarks',
  'archive-settings': 'bookmarks',
};

export const Route = createFileRoute('/_app/settings')({
  validateSearch: z.object({
    section: z.enum(SECTIONS).optional().catch(undefined),
  }),
  component: SettingsPage,
});

const box = 'flex flex-col gap-6 rounded-xl border border-border bg-surface p-6';

function SettingsPage() {
  const { t } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  const logout = useLogout();
  const { section: chosen } = Route.useSearch();
  const anchor = useLocation({ select: (location) => location.hash });
  const isAdmin = user?.role === 'admin';
  const mailEnabled = useQuery(authStatusQuery).data?.mailEnabled;
  const inbox = useQuery(myInboxQuery);
  const ai = useQuery(aiStatusQuery).data;
  // AI switched off on the server removes all AI interface, this category included.
  const sections = SECTIONS.filter(
    (each) => (each !== 'admin' || isAdmin) && (each !== 'ai' || !ai?.disabledByServer),
  );
  const aiOffered = ai ? Object.values(ai.offered).some(Boolean) : undefined;
  const fromAnchor = anchor ? SECTION_OF_ANCHOR[anchor] : undefined;
  const section: SettingsSection = chosen ?? fromAnchor ?? 'appearance';
  // Phones: the overview first, a category only once one was chosen.
  const picked = chosen !== undefined || fromAnchor !== undefined;

  const content: Record<SettingsSection, ReactNode> = {
    appearance: (
      <section aria-labelledby="appearance" className={box}>
        <h2 id="appearance" className="text-lg font-semibold">
          {t('pages.settings.appearance')}
        </h2>
        <ThemeSwitcher />
        <AppearanceOptions />
        <LanguageSwitcher saveToAccount />
        <CustomCssEditor />
      </section>
    ),
    bookmarks: (
      <>
        <TrashSettings />
        <LinkCheckSettings />
        <UsageSettings />
        <ArchiveSettings />
      </>
    ),
    data: (
      <>
        <ImportSection />
        <SubscriptionsSection />
        <ExportSection />
        <UserBackupSection />
      </>
    ),
    notifications:
      mailEnabled === false && inbox.isSuccess && !inbox.data.address ? (
        <NotSetUp
          title={t('pages.settings.sections.notifications')}
          text={t('pages.settings.notSetUp.notifications')}
          isAdmin={isAdmin}
        />
      ) : (
        <>
          <NotificationSettings />
          <InboxAddressSection />
        </>
      ),
    ai:
      aiOffered === false ? (
        <NotSetUp
          title={t('pages.settings.sections.ai')}
          text={t('pages.settings.notSetUp.ai')}
          isAdmin={isAdmin}
        />
      ) : (
        <AiPersonalSection />
      ),
    apps: (
      <>
        <DesktopSection />
        <ExtensionSection />
        <InstallSection />
        <OfflineSection />
        <BookmarkletSection />
      </>
    ),
    sharing: <SharedLinksSection />,
    security: (
      <>
        <TwoFactorSection />
        <ApiTokensSection />
        <WebhooksSection />
      </>
    ),
    account: (
      <section aria-labelledby="account" className={box}>
        <h2 id="account" className="text-lg font-semibold">
          {t('pages.settings.account')}
        </h2>
        <p className="text-sm text-muted">{t('auth.signedInAs', { email: user?.email ?? '' })}</p>
        <Button
          variant="secondary"
          className="self-start"
          disabled={logout.isPending}
          onClick={() => {
            logout.mutate();
          }}
        >
          {t('auth.logout')}
        </Button>
      </section>
    ),
    admin: isAdmin ? (
      <>
        <section aria-labelledby="administration" className={box}>
          <h2 id="administration" className="text-lg font-semibold">
            {t('admin.title')}
          </h2>
          <p className="text-sm text-muted">{t(mailEnabled ? 'admin.introMail' : 'admin.intro')}</p>
          <Link to="/admin" className="self-start text-sm underline">
            {t('admin.navLink')}
          </Link>
        </section>
        <BackupSection />
        <UserBackupAdminSection />
        <AiAdminSection />
        <MailAdminSection />
        <SsoAdminSection />
        <SharingAdminSection />
        <InboxAdminSection />
      </>
    ) : null,
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl md:text-[1.875rem]">{t('pages.settings.title')}</h1>
        <Link to="/help" className="text-sm text-accent-ink underline">
          {t('nav.help')}
        </Link>
      </div>
      <div className="grid gap-8 md:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          aria-label={t('pages.settings.sectionsLabel')}
          className={`${picked ? 'hidden md:block' : ''} md:sticky md:top-4 md:self-start`}
        >
          <ul className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-2">
            {sections.map((each) => (
              <li key={each}>
                <Link
                  to="/settings"
                  search={{ section: each }}
                  aria-current={each === section ? 'page' : undefined}
                  className="flex min-h-11 flex-col justify-center rounded-[0.625rem] px-3 py-2 text-sm text-fg-secondary hover:bg-surface-muted aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent-ink"
                >
                  {t(`pages.settings.sections.${each}`)}
                  <span className="text-xs font-normal text-muted">
                    {t(`pages.settings.hints.${each}`)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={`${picked ? '' : 'hidden md:flex'} flex max-w-2xl min-w-0 flex-col gap-6`}>
          <div className="flex items-center justify-between gap-2">
            <Link to="/settings" className="text-sm text-accent-ink underline md:hidden">
              ← {t('pages.settings.allSections')}
            </Link>
            <span className="ml-auto flex items-center gap-1 text-sm text-muted">
              {t(`pages.settings.sections.${section}`)}
              <HelpButton
                topic={section === 'admin' ? 'adminUsers' : section}
                label={t(`pages.settings.sections.${section}`)}
              />
            </span>
          </div>
          {content[section]}
        </div>
      </div>
    </div>
  );
}
