import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { offlineIndex } from '../lib/offline.js';
import { hostname } from '../lib/url.js';

/**
 * Articles kept on this device for offline reading (ADR 0079). Works without the server: it
 * reads the browser's cache only, so it needs no sign-in check.
 */
export const Route = createFileRoute('/offline')({ component: OfflinePage });

function OfflinePage() {
  const { t, i18n } = useTranslation();
  const index = useQuery({
    queryKey: ['offline-index'],
    queryFn: offlineIndex,
    networkMode: 'always',
  });
  useEffect(() => {
    document.title = `${t('offline.title')} – ${t('app.name')}`;
  }, [t]);
  const items = index.data?.items ?? [];

  return (
    <main id="main" className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold">{t('offline.title')}</h1>
      {index.data ? (
        <p className="text-sm text-muted">
          {t('offline.savedAt', {
            date: new Intl.DateTimeFormat(i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(index.data.savedAt)),
          })}
        </p>
      ) : null}
      {index.isPending ? <p className="text-muted">{t('common.loading')}</p> : null}
      {!index.isPending && items.length === 0 ? <p>{t('offline.empty')}</p> : null}
      {items.length > 0 ? (
        <ul aria-label={t('offline.listLabel')} className="flex flex-col divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="py-3">
              <Link
                to="/read/$bookmarkId"
                params={{ bookmarkId: item.id }}
                className="font-medium hover:underline"
              >
                {item.title || item.url}
              </Link>
              <div className="text-sm text-muted">
                {hostname(item.url)}
                {item.pinned ? ` · ${t('offline.pinned')}` : ''}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <Link to="/" className="self-start text-sm text-accent underline">
        {t('offline.backToHort')}
      </Link>
    </main>
  );
}
