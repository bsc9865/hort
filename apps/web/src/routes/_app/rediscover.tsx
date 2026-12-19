import type { Bookmark } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, updateBookmark } from '../../api/bookmarks.js';
import { rediscoverKeys, rediscoverQuery } from '../../api/rediscover.js';
import { Button } from '../../components/Button.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { PageChangedBadge } from '../../components/PageChanges.js';
import { useToast } from '../../components/Toast.js';
import { openTracking } from '../../lib/opens.js';
import { inDays } from '../../lib/reminder.js';
import { hostname } from '../../lib/url.js';
import { HelpButton } from '../../help/HelpButton.js';

/** Reminders, "on this day", a random pick and the week in numbers (ADR 0051). */
export const Route = createFileRoute('/_app/rediscover')({ component: RediscoverPage });

const box = 'flex flex-col gap-3 rounded-xl border border-border bg-surface p-6';

function RediscoverPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [round, setRound] = useState(0);
  const data = useQuery(rediscoverQuery(round));
  const [error, setError] = useState<unknown>(null);
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(value));
  const title = (bookmark: Bookmark) => bookmark.title || hostname(bookmark.url);

  const setReminder = (bookmark: Bookmark, remindAt: string | null, message: string) => {
    setError(null);
    updateBookmark(bookmark.id, { remindAt }).then(
      async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: rediscoverKeys.all }),
          queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
        ]);
        toast(message);
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  const row = (bookmark: Bookmark, meta: string, actions?: ReactNode) => (
    <li key={bookmark.id} className="flex flex-wrap items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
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
        <p className="truncate text-sm text-muted">
          {hostname(bookmark.url)} · {meta}
        </p>
      </div>
      {actions}
    </li>
  );

  const result = data.data;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">{t('rediscover.title')}</h1>
          <HelpButton topic="rediscover" label={t('rediscover.title')} />
        </div>
        <p className="text-sm text-muted">{t('rediscover.intro')}</p>
      </div>
      <ErrorAlert error={data.error ?? error} />
      {result ? (
        <>
          <section aria-labelledby="rediscover-week" className={box}>
            <h2 id="rediscover-week" className="text-lg font-semibold">
              {t('rediscover.weekTitle')}
            </h2>
            <p className="text-sm">
              {t('rediscover.weekSaved', { count: result.week.saved })} ·{' '}
              {t('rediscover.weekOpened', { count: result.week.opened })}
            </p>
          </section>

          <section aria-labelledby="rediscover-due" className={box}>
            <h2 id="rediscover-due" className="text-lg font-semibold">
              {t('rediscover.dueTitle')}
            </h2>
            {result.due.length === 0 ? (
              <p className="text-sm text-muted">{t('rediscover.dueEmpty')}</p>
            ) : (
              <ul aria-labelledby="rediscover-due" className="flex flex-col divide-y divide-border">
                {result.due.map((bookmark) =>
                  row(
                    bookmark,
                    t('rediscover.dueSince', { date: formatDate(bookmark.remindAt ?? '') }),
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        className="px-3 py-1.5"
                        aria-label={t('rediscover.doneLabel', { title: title(bookmark) })}
                        onClick={() => {
                          setReminder(bookmark, null, t('rediscover.doneToast'));
                        }}
                      >
                        {t('rediscover.done')}
                      </Button>
                      <Button
                        variant="ghost"
                        className="px-3 py-1.5"
                        aria-label={t('rediscover.weekLaterLabel', { title: title(bookmark) })}
                        onClick={() => {
                          setReminder(bookmark, inDays(7), t('rediscover.snoozedToast'));
                        }}
                      >
                        {t('rediscover.weekLater')}
                      </Button>
                      <Button
                        variant="ghost"
                        className="px-3 py-1.5"
                        aria-label={t('rediscover.monthLaterLabel', { title: title(bookmark) })}
                        onClick={() => {
                          setReminder(bookmark, inDays(30), t('rediscover.snoozedToast'));
                        }}
                      >
                        {t('rediscover.monthLater')}
                      </Button>
                    </div>,
                  ),
                )}
              </ul>
            )}
            {result.upcoming.length > 0 ? (
              <>
                <h3 id="rediscover-upcoming" className="mt-2 text-sm font-semibold">
                  {t('rediscover.upcomingTitle')}
                </h3>
                <ul
                  aria-labelledby="rediscover-upcoming"
                  className="flex flex-col divide-y divide-border"
                >
                  {result.upcoming.map((bookmark) =>
                    row(
                      bookmark,
                      t('rediscover.dueOn', { date: formatDate(bookmark.remindAt ?? '') }),
                    ),
                  )}
                </ul>
              </>
            ) : null}
          </section>

          {result.changed.length > 0 ? (
            <section aria-labelledby="rediscover-changed" className={box}>
              <h2 id="rediscover-changed" className="text-lg font-semibold">
                {t('watch.rediscoverTitle')}
              </h2>
              <ul
                aria-labelledby="rediscover-changed"
                className="flex flex-col divide-y divide-border"
              >
                {result.changed.map((bookmark) =>
                  row(
                    bookmark,
                    t('watch.changedOn', {
                      date: formatDate(bookmark.watch?.changedAt ?? bookmark.updatedAt),
                    }),
                    <PageChangedBadge bookmark={bookmark} name={title(bookmark)} />,
                  ),
                )}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="rediscover-day" className={box}>
            <h2 id="rediscover-day" className="text-lg font-semibold">
              {t('rediscover.onThisDayTitle')}
            </h2>
            {result.onThisDay.length === 0 ? (
              <p className="text-sm text-muted">{t('rediscover.onThisDayEmpty')}</p>
            ) : (
              <ul aria-labelledby="rediscover-day" className="flex flex-col divide-y divide-border">
                {result.onThisDay.map((bookmark) =>
                  row(
                    bookmark,
                    t('rediscover.savedYearsAgo', {
                      count: new Date().getFullYear() - new Date(bookmark.createdAt).getFullYear(),
                    }),
                  ),
                )}
              </ul>
            )}
          </section>

          <section aria-labelledby="rediscover-random" className={box}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="rediscover-random" className="text-lg font-semibold">
                {t('rediscover.randomTitle')}
              </h2>
              {/* Nothing to shuffle while there are no random finds yet. */}
              {result.random.length > 0 ? (
                <Button
                  variant="secondary"
                  className="px-3 py-1.5"
                  onClick={() => {
                    setRound((current) => current + 1);
                  }}
                >
                  {t('rediscover.randomAgain')}
                </Button>
              ) : null}
            </div>
            {result.random.length === 0 ? (
              <p className="text-sm text-muted">{t('rediscover.randomEmpty')}</p>
            ) : (
              <ul
                aria-labelledby="rediscover-random"
                className="flex flex-col divide-y divide-border"
              >
                {result.random.map((bookmark) =>
                  row(bookmark, t('bookmarks.savedOn', { date: formatDate(bookmark.createdAt) })),
                )}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
