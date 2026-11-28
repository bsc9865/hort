import { useTranslation } from 'react-i18next';

/** Collapsible cheat sheet of the search syntax (native <details>: keyboard accessible). */
export function SearchHelp() {
  const { t } = useTranslation();
  const items = [
    t('search.helpWords'),
    t('search.helpPhrase'),
    t('search.helpExclude'),
    t('search.helpTag'),
    t('search.helpSite'),
    t('search.helpIn'),
    t('search.helpIs'),
    t('search.helpType'),
    t('search.helpDate'),
    t('search.helpUsage'),
    t('search.helpArchive'),
  ];
  return (
    <details className="rounded-lg border border-border bg-surface px-4 py-2 text-sm">
      <summary className="cursor-pointer font-medium">{t('search.helpTitle')}</summary>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-muted">
        {items.map((item) => (
          <li key={item}>
            <code className="font-mono text-fg">{item}</code>
          </li>
        ))}
      </ul>
    </details>
  );
}
