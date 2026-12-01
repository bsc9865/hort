import type { FeedInfo } from '@hort/shared';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, unwrap } from '../api/client.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { authStatusQuery } from '../api/auth.js';
import { useToast } from './Toast.js';

const path = (id: string) => ({ params: { path: { id } } });
const feedQuery = (collectionId: string) =>
  queryOptions({
    queryKey: ['feed', collectionId] as const,
    queryFn: ({ signal }): Promise<FeedInfo> =>
      unwrap(api.GET('/collections/{id}/feed', { ...path(collectionId), signal })),
  });

/** Private RSS feed of a collection or smart list (ADR 0057): on, new address, off. */
export function FeedManager({ collectionId }: { collectionId: string }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const urlId = useId();
  const feed = useQuery(feedQuery(collectionId));
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const run = (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    action()
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: ['feed', collectionId] });
        toast(message);
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const enable = () => unwrap(api.PUT('/collections/{id}/feed', path(collectionId)));
  const disable = () => unwrap(api.DELETE('/collections/{id}/feed', path(collectionId)));
  const url = feed.data?.url ?? null;
  // Turned off by the administrator (ADR 0082): no new feeds.
  const feedsAllowed = useQuery(authStatusQuery).data?.publicFeeds ?? true;
  const fetched = feed.data?.lastFetchedAt;

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-muted">{t('feeds.intro')}</p>
      <ErrorAlert error={feed.error ?? error} />
      {url ? (
        <>
          <label htmlFor={urlId} className="font-medium">
            {t('feeds.address')}
          </label>
          <input
            id={urlId}
            readOnly
            value={url}
            onFocus={(event) => {
              event.target.select();
            }}
            className="rounded-md border border-border bg-bg px-3 py-2 font-mono text-xs"
          />
          <p className="text-muted">
            {fetched
              ? t('feeds.lastFetched', {
                  date: new Intl.DateTimeFormat(i18n.language, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }).format(new Date(fetched)),
                })
              : t('feeds.neverFetched')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void navigator.clipboard.writeText(url).then(() => {
                  toast(t('feeds.copied'));
                });
              }}
            >
              {t('feeds.copy')}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                run(enable, t('feeds.rotated'));
              }}
            >
              {t('feeds.rotate')}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                run(disable, t('feeds.disabled'));
              }}
            >
              {t('feeds.disable')}
            </Button>
          </div>
        </>
      ) : feed.data && !feedsAllowed ? (
        <p role="status" className="rounded-md border border-border bg-bg p-3">
          {t('sharing.feedsOff')}
        </p>
      ) : feed.data ? (
        <Button
          className="self-start"
          disabled={busy}
          onClick={() => {
            run(enable, t('feeds.enabled'));
          }}
        >
          {t('feeds.enable')}
        </Button>
      ) : null}
    </div>
  );
}
