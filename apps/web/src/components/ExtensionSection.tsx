import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { isDesktop } from '../lib/desktop.js';
import { useServerOrigin } from '../lib/server-origin.js';
import { HelpButton } from '../help/HelpButton.js';

const DOWNLOAD = 'https://github.com/bsc9865/hort/releases/latest';
const GUIDE = 'https://github.com/bsc9865/hort/blob/main/docs/extension.md';

/**
 * Settings section: how to get and connect the browser extension – the easiest way to save
 * pages, which was otherwise only mentioned next to API tokens. Not in the desktop app, whose
 * own address is not the one the extension needs.
 */
export function ExtensionSection() {
  const { t } = useTranslation();
  const origin = useServerOrigin();
  if (isDesktop) return null;
  const link = 'text-accent-ink underline';
  return (
    <section
      id="extension"
      aria-labelledby="extension-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="extension-title" className="text-lg font-semibold">
          {t('extensionSection.title')}
        </h2>
        <HelpButton topic="extension" label={t('extensionSection.title')} />
      </div>
      <p className="text-sm text-muted">{t('extensionSection.intro')}</p>
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
        <li>
          {t('extensionSection.stepDownload')}{' '}
          <a href={DOWNLOAD} target="_blank" rel="noopener noreferrer" className={link}>
            {t('extensionSection.download')}
          </a>
        </li>
        <li>
          {t('extensionSection.stepConnect')}{' '}
          <code className="rounded bg-surface-muted px-1.5 py-0.5 break-all">{origin}</code>
        </li>
      </ol>
      <p className="text-sm text-muted">
        {t('extensionSection.stepToken')}{' '}
        <Link to="/settings" search={{ section: 'security' }} hash="api-tokens" className={link}>
          {t('extensionSection.token')}
        </Link>
      </p>
      <p className="text-sm text-muted">
        {t('extensionSection.notInStores')}{' '}
        <a href={GUIDE} target="_blank" rel="noopener noreferrer" className={link}>
          {t('extensionSection.guide')}
        </a>
      </p>
    </section>
  );
}
