import type { Subscription } from '@hort/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { api, unwrap } from '../api/client.js';
import { collectionsQuery, isSmartList } from '../api/collections.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { ApiRequestError } from '../api/client.js';
import { TagInput } from './TagInput.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';
import { HelpButton } from '../help/HelpButton.js';

const subscriptionsQuery = queryOptions({
  queryKey: ['subscriptions'] as const,
  queryFn: async ({ signal }): Promise<Subscription[]> =>
    (await unwrap(api.GET('/subscriptions', { signal }))).items,
});

/** Settings: RSS/Atom feeds whose new entries become bookmarks (ADR 0094). */
export function SubscriptionsSection() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const collectionId = useId();
  const subscriptions = useQuery(subscriptionsQuery).data ?? [];
  const collections = (useQuery(collectionsQuery).data ?? []).filter((c) => !isSmartList(c));
  const [url, setUrl] = useState('');
  const [target, setTarget] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: subscriptionsQuery.queryKey }),
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
    ]);
  const add = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/subscriptions', {
          body: { url: url.trim(), collectionId: target === '' ? null : target, tags },
        }),
      ),
    onSuccess: async (created) => {
      setUrl('');
      setTags([]);
      await refresh();
      toast(
        t('subscriptions.added', {
          title: created.title || created.url,
          count: created.savedCount,
        }),
      );
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/subscriptions/{id}', { params: { path: { id } } })),
    onSuccess: async () => {
      await refresh();
      toast(t('subscriptions.removed'));
    },
  });
  const toggle = useMutation({
    mutationFn: (sub: Subscription) =>
      unwrap(
        api.PATCH('/subscriptions/{id}', {
          params: { path: { id: sub.id } },
          body: { enabled: !sub.enabled },
        }),
      ),
    onSuccess: refresh,
  });
  const check = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/subscriptions/{id}/check', { params: { path: { id } } })),
    onSuccess: () => {
      toast(t('subscriptions.checking'));
      setTimeout(() => void refresh(), 4000);
    },
  });
  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (url.trim() !== '') add.mutate();
  };
  const when = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
  const pathOf = (id: string | null) => collections.find((c) => c.id === id)?.path;

  // What was wrong with the address, said at the field (not a feed, unreachable, …).
  const issue =
    add.error instanceof ApiRequestError
      ? add.error.issues.find((candidate) => candidate.path[0] === 'url')?.code
      : undefined;
  const URL_ISSUES = ['not_a_feed', 'unreachable', 'private_address', 'already_following'] as const;
  const urlIssue = URL_ISSUES.find((known) => known === issue);

  return (
    <section
      aria-labelledby="subscriptions-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="subscriptions-title" className="text-lg font-semibold">
          {t('subscriptions.title')}
        </h2>
        <HelpButton topic="feeds" label={t('subscriptions.title')} />
      </div>
      <p className="text-sm text-muted">{t('subscriptions.intro')}</p>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
        {urlIssue ? null : <ErrorAlert error={add.error} />}
        <TextField
          label={t('subscriptions.url')}
          name="feed"
          type="url"
          inputMode="url"
          autoComplete="off"
          value={url}
          hint={t('subscriptions.urlHint')}
          error={urlIssue ? t(`subscriptions.errors.${urlIssue}`) : undefined}
          onChange={(event) => {
            setUrl(event.target.value);
            add.reset();
          }}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={collectionId} className="text-sm font-medium">
            {t('subscriptions.collection')}
          </label>
          <select
            id={collectionId}
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            <option value="">{t('subscriptions.noCollection')}</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <TagInput value={tags} onChange={setTags} />
        <Button type="submit" className="self-start" disabled={add.isPending || url.trim() === ''}>
          {add.isPending ? t('subscriptions.adding') : t('subscriptions.add')}
        </Button>
      </form>
      {subscriptions.length > 0 ? (
        <ul aria-label={t('subscriptions.listLabel')} className="flex flex-col gap-2">
          {subscriptions.map((sub) => {
            const name = sub.title || sub.url;
            return (
              <li
                key={sub.id}
                className="flex flex-col gap-1.5 rounded-lg border border-border p-3 text-sm"
              >
                <span className="font-semibold">{name}</span>
                <span className="break-all text-xs text-muted">{sub.url}</span>
                <span className="text-xs text-fg-secondary">
                  {[
                    pathOf(sub.collectionId) ?? t('subscriptions.noCollection'),
                    sub.tags.length > 0 ? sub.tags.map((tag) => `#${tag}`).join(' ') : null,
                    t('subscriptions.saved', { count: sub.savedCount }),
                    sub.enabled ? null : t('subscriptions.paused'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {sub.lastCheckedAt ? (
                  <span
                    className={`text-xs ${sub.lastOk === false ? 'text-danger' : 'text-muted'}`}
                  >
                    {sub.lastOk === false
                      ? t('subscriptions.lastFailed', {
                          when: when(sub.lastCheckedAt),
                          error: sub.lastError ?? '',
                        })
                      : t('subscriptions.lastOk', { when: when(sub.lastCheckedAt) })}
                  </span>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    className="px-3 py-1.5"
                    aria-label={t('subscriptions.checkLabel', { name })}
                    onClick={() => {
                      check.mutate(sub.id);
                    }}
                  >
                    {t('subscriptions.check')}
                  </Button>
                  <Button
                    variant="ghost"
                    className="px-3 py-1.5"
                    aria-label={t(
                      sub.enabled ? 'subscriptions.pauseLabel' : 'subscriptions.resumeLabel',
                      { name },
                    )}
                    onClick={() => {
                      toggle.mutate(sub);
                    }}
                  >
                    {sub.enabled ? t('subscriptions.pause') : t('subscriptions.resume')}
                  </Button>
                  <Button
                    variant="ghost"
                    className="px-3 py-1.5 text-danger"
                    aria-label={t('subscriptions.removeLabel', { name })}
                    onClick={() => {
                      remove.mutate(sub.id);
                    }}
                  >
                    {t('subscriptions.remove')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
