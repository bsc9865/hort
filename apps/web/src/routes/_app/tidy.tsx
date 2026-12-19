import type { Bookmark, UsageSuggestionKind } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, bulkAction, undoBulk } from '../../api/bookmarks.js';
import { dismissUsageSuggestion, usageKeys, usageSuggestionsQuery } from '../../api/usage.js';
import { AddToCockpitForm, placeBookmark } from '../../components/AddToCockpitForm.js';
import { Button } from '../../components/Button.js';
import { CleanupSection } from '../../components/CleanupSection.js';
import { OrganizeSection } from '../../components/OrganizeSection.js';
import { Dialog } from '../../components/Dialog.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { useToast } from '../../components/Toast.js';
import { openTracking } from '../../lib/opens.js';
import { hostname } from '../../lib/url.js';
import { HelpButton } from '../../help/HelpButton.js';

/** Tidy-up suggestions from usage tracking (ADR 0050): nothing changes without a click. */
export const Route = createFileRoute('/_app/tidy')({ component: TidyPage });

const box = 'flex flex-col gap-3 rounded-xl border border-border bg-surface p-6';

function TidyPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const suggestions = useQuery(usageSuggestionsQuery);
  const [placing, setPlacing] = useState<Bookmark | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const closePlace = useCallback(() => {
    setPlacing(null);
  }, []);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: usageKeys.all }),
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
    ]);
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(value));

  const dismiss = (bookmark: Bookmark, kind: UsageSuggestionKind) => {
    setError(null);
    dismissUsageSuggestion(bookmark.id, kind).then(refresh, (caught: unknown) => {
      setError(caught);
    });
  };

  const toCatalog = (ids: string[]) => {
    setError(null);
    setBusy(true);
    bulkAction(ids, { type: 'setStatus', status: 'catalog' })
      .then(async ({ affected, operationId }) => {
        await refresh();
        toast(t('tidy.movedToCatalog', { count: affected }), {
          ...(operationId
            ? {
                action: {
                  label: t('bookmarks.undo'),
                  onClick: () => {
                    undoBulk(operationId).then(
                      async (restored) => {
                        await refresh();
                        toast(t('bulk.undone', { count: restored }));
                      },
                      (caught: unknown) => {
                        setError(caught);
                      },
                    );
                  },
                },
              }
            : {}),
        });
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const data = suggestions.data;
  const title = (bookmark: Bookmark) => bookmark.title || hostname(bookmark.url);
  const link = (bookmark: Bookmark) => (
    <a
      href={bookmark.url}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium hover:underline"
      {...openTracking(bookmark.id)}
    >
      {title(bookmark)}
      <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
    </a>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">{t('tidy.title')}</h1>
          <HelpButton topic="tidy" label={t('tidy.title')} />
        </div>
        <p className="text-sm text-muted">{t('tidy.intro')}</p>
      </div>
      <ErrorAlert error={suggestions.error ?? error} />
      {data ? (
        <>
          <section aria-labelledby="tidy-cockpit" className={box}>
            <h2 id="tidy-cockpit" className="text-lg font-semibold">
              {t('tidy.cockpitTitle')}
            </h2>
            <p className="text-sm text-muted">{t('tidy.cockpitHint')}</p>
            {data.cockpit.length === 0 ? (
              <p className="text-sm text-muted">{t('tidy.cockpitEmpty')}</p>
            ) : (
              <ul aria-labelledby="tidy-cockpit" className="flex flex-col divide-y divide-border">
                {data.cockpit.map((bookmark) => (
                  <li key={bookmark.id} className="flex flex-wrap items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      {link(bookmark)}
                      <p className="text-sm text-muted">
                        {t('bookmarks.openedStats', {
                          count: bookmark.openCount,
                          date: bookmark.lastOpenedAt ? formatDate(bookmark.lastOpenedAt) : '',
                        })}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      className="px-3 py-1.5"
                      aria-label={t('tidy.addToCockpitLabel', { title: title(bookmark) })}
                      onClick={() => {
                        setPlacing(bookmark);
                      }}
                    >
                      {t('tidy.addToCockpit')}
                    </Button>
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5"
                      aria-label={t('tidy.dismissLabel', { title: title(bookmark) })}
                      onClick={() => {
                        dismiss(bookmark, 'cockpit');
                      }}
                    >
                      {t('tidy.dismiss')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="tidy-catalog" className={box}>
            <h2 id="tidy-catalog" className="text-lg font-semibold">
              {t('tidy.catalogTitle')}
            </h2>
            {data.catalogMonths === 0 ? (
              <p className="text-sm text-muted">
                {t('tidy.catalogOff')}{' '}
                <Link to="/settings" search={{ section: 'bookmarks' }} className="underline">
                  {t('tidy.toSettings')}
                </Link>
              </p>
            ) : (
              <>
                <p className="text-sm text-muted">
                  {t('tidy.catalogHint', { count: data.catalogMonths })}
                </p>
                {data.catalog.length === 0 ? (
                  <p className="text-sm text-muted">{t('tidy.catalogEmpty')}</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm" role="status">
                        {t('tidy.catalogCount', { count: data.catalogTotal })}
                      </p>
                      <Button
                        className="px-3 py-1.5"
                        disabled={busy}
                        onClick={() => {
                          toCatalog(data.catalog.map((b) => b.id));
                        }}
                      >
                        {t('tidy.allToCatalog', { count: data.catalog.length })}
                      </Button>
                    </div>
                    <ul
                      aria-labelledby="tidy-catalog"
                      className="flex flex-col divide-y divide-border"
                    >
                      {data.catalog.map((bookmark) => (
                        <li key={bookmark.id} className="flex flex-wrap items-center gap-3 py-2">
                          <div className="min-w-0 flex-1">
                            {link(bookmark)}
                            <p className="text-sm text-muted">
                              {bookmark.lastOpenedAt
                                ? t('tidy.lastOpened', { date: formatDate(bookmark.lastOpenedAt) })
                                : t('tidy.neverOpened', { date: formatDate(bookmark.createdAt) })}
                            </p>
                          </div>
                          <Button
                            variant="secondary"
                            className="px-3 py-1.5"
                            disabled={busy}
                            aria-label={t('tidy.toCatalogLabel', { title: title(bookmark) })}
                            onClick={() => {
                              toCatalog([bookmark.id]);
                            }}
                          >
                            {t('tidy.toCatalog')}
                          </Button>
                          <Button
                            variant="ghost"
                            className="px-3 py-1.5"
                            aria-label={t('tidy.keepLabel', { title: title(bookmark) })}
                            onClick={() => {
                              dismiss(bookmark, 'catalog');
                            }}
                          >
                            {t('tidy.keep')}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </section>
        </>
      ) : null}
      <CleanupSection />
      <OrganizeSection />
      <Dialog open={placing !== null} onClose={closePlace} title={t('catalog.addToCockpitTitle')}>
        {placing ? (
          <AddToCockpitForm
            place={placeBookmark(placing.id)}
            onAdded={() => {
              closePlace();
              void refresh();
              toast(t('tidy.addedToCockpit'));
            }}
            onCancel={closePlace}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
