import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { requestAddBookmark } from '../../lib/add-request.js';

const card =
  'flex h-full flex-col gap-1 rounded-xl border border-border bg-surface p-4 text-left hover:border-accent hover:bg-accent-soft/40';

function Choice({
  title,
  text,
  primary = false,
}: {
  title: string;
  text: string;
  primary?: boolean;
}) {
  return (
    <>
      <span className={`font-semibold ${primary ? 'text-accent-ink' : ''}`}>{title}</span>
      <span className="text-sm text-muted">{text}</span>
    </>
  );
}

/**
 * A brand-new account (no bookmarks, no cockpit): what cockpit, library and catalog are, and
 * three ways to start – bring the browser's bookmarks (the usual one), save a first page, or
 * start with an empty tab (ADR 0091).
 */
export function CockpitWelcome({ onNewTab }: { onNewTab: () => void }): ReactNode {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby="welcome-title"
      className="flex flex-col gap-6 rounded-xl border border-border bg-surface-muted/50 p-6 md:p-8"
    >
      <div className="flex flex-col gap-3">
        <h2 id="welcome-title" className="text-xl font-semibold">
          {t('cockpit.welcome.title')}
        </h2>
        <ul className="flex max-w-prose flex-col gap-1.5 text-sm text-fg-secondary">
          <li>
            <strong>{t('nav.cockpit')}</strong> – {t('cockpit.welcome.cockpit')}
          </li>
          <li>
            <strong>{t('nav.library')}</strong> – {t('cockpit.welcome.library')}
          </li>
          <li>
            <strong>{t('catalog.badge')}</strong> – {t('cockpit.welcome.catalog')}
          </li>
        </ul>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="font-semibold">{t('cockpit.welcome.question')}</h3>
        <ul className="grid gap-3 md:grid-cols-3">
          <li>
            <Link to="/settings" search={{ section: 'data' }} className={`${card} border-accent`}>
              <Choice
                primary
                title={t('cockpit.welcome.importTitle')}
                text={t('cockpit.welcome.importText')}
              />
            </Link>
          </li>
          <li>
            <button type="button" className={`${card} w-full`} onClick={requestAddBookmark}>
              <Choice title={t('cockpit.welcome.saveTitle')} text={t('cockpit.welcome.saveText')} />
            </button>
          </li>
          <li>
            <button type="button" className={`${card} w-full`} onClick={onNewTab}>
              <Choice
                title={t('cockpit.welcome.emptyTitle')}
                text={t('cockpit.welcome.emptyText')}
              />
            </button>
          </li>
        </ul>
      </div>
      <p className="text-sm text-muted">
        {t('cockpit.welcome.extension')}{' '}
        <Link
          to="/settings"
          search={{ section: 'apps' }}
          hash="extension"
          className="text-accent-ink underline"
        >
          {t('cockpit.welcome.extensionLink')}
        </Link>
      </p>
    </section>
  );
}
