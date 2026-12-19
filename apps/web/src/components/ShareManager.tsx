import { SHARE_PASSWORD_MIN_LENGTH, type Share, type ShareKind } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { shareApi, shareKeys, shareUrl, targetSharesQuery } from '../api/shares.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { authStatusQuery } from '../api/auth.js';
import { useToast } from './Toast.js';
import { serverOrigin, useServerOrigin } from '../lib/server-origin.js';

const EXPIRY_CHOICES = [0, 1, 7, 30, 90] as const;

interface ShareManagerProps {
  kind: ShareKind;
  targetId: string;
  targetName: string;
}

/** Content of the share dialog: create public links for a collection or tab, manage existing. */
export function ShareManager({ kind, targetId, targetName }: ShareManagerProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const existing = useQuery(targetSharesQuery(kind, targetId));
  // Turned off by the administrator (ADR 0082): existing links can still be revoked.
  const linksAllowed = useQuery(authStatusQuery).data?.publicLinks ?? true;
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string>();
  const [expiry, setExpiry] = useState(0);
  const [includeSubcollections, setIncludeSubcollections] = useState(true);
  const [includeNotesAndTags, setIncludeNotesAndTags] = useState(false);

  const create = useMutation({
    mutationFn: () =>
      shareApi.create({
        kind,
        targetId,
        ...(password ? { password } : {}),
        expiresInDays: expiry === 0 ? null : expiry,
        includeSubcollections,
        includeNotesAndTags,
      }),
    onSuccess: async (share) => {
      setPassword('');
      await queryClient.invalidateQueries({ queryKey: shareKeys.all });
      toast(t('shares.created'));
      // Ready to paste right away (ignored when the browser refuses).
      void serverOrigin()
        .then((origin) => navigator.clipboard.writeText(shareUrl(origin, share.token)))
        .catch(() => undefined);
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = password !== '' && password.length < SHARE_PASSWORD_MIN_LENGTH;
    setPasswordError(invalid ? t('shares.passwordHint') : undefined);
    if (!invalid) create.mutate();
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">{t('shares.intro')}</p>
      {linksAllowed ? null : (
        <p role="status" className="rounded-md border border-border bg-bg p-3 text-sm">
          {t('sharing.linksOff')}
        </p>
      )}
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3" hidden={!linksAllowed}>
        <ErrorAlert error={create.error} />
        <TextField
          label={t('shares.password')}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
          hint={t('shares.passwordHint')}
          error={passwordError}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-expiry`} className="text-sm font-medium">
            {t('shares.expiry')}
          </label>
          <select
            id={`${id}-expiry`}
            value={expiry}
            onChange={(event) => {
              setExpiry(Number(event.target.value));
            }}
            className="rounded-md border border-border bg-surface px-2 py-2 text-sm"
          >
            {EXPIRY_CHOICES.map((days) => (
              <option key={days} value={days}>
                {days === 0 ? t('shares.never') : t('shares.inDays', { count: days })}
              </option>
            ))}
          </select>
        </div>
        {kind === 'collection' ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeSubcollections}
              onChange={(event) => {
                setIncludeSubcollections(event.target.checked);
              }}
            />
            {t('shares.includeSubcollections')}
          </label>
        ) : null}
        <div className="flex flex-col gap-0.5">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              aria-describedby={`${id}-notes-hint`}
              checked={includeNotesAndTags}
              onChange={(event) => {
                setIncludeNotesAndTags(event.target.checked);
              }}
            />
            {t('shares.includeNotesAndTags')}
          </label>
          <p id={`${id}-notes-hint`} className="pl-6 text-xs text-muted">
            {t('shares.includeNotesAndTagsHint')}
          </p>
        </div>
        <Button type="submit" className="self-start" disabled={create.isPending}>
          {t('shares.create')}
        </Button>
      </form>

      <section aria-labelledby={`${id}-existing`} className="flex flex-col gap-2">
        <h3 id={`${id}-existing`} className="text-sm font-semibold">
          {t('shares.existing')}
        </h3>
        <ErrorAlert error={existing.error} />
        {existing.data?.length === 0 ? (
          <p className="text-sm text-muted">{t('shares.none')}</p>
        ) : null}
        {existing.data && existing.data.length > 0 ? (
          <ul className="flex flex-col divide-y divide-border">
            {existing.data.map((share) => (
              <ShareItem key={share.id} share={share} name={targetName} />
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}

/** One public link: address, details, copy, remove password, revoke (used in settings too). */
export function ShareItem({
  share,
  name,
  showTarget = false,
}: {
  share: Share;
  name: string;
  showTarget?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const origin = useServerOrigin();
  const url = shareUrl(origin, share.token);
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(value));
  const done = (message: string) => async () => {
    await queryClient.invalidateQueries({ queryKey: shareKeys.all });
    toast(message);
  };
  const removePassword = useMutation({
    mutationFn: () => shareApi.update(share.id, { password: null }),
    onSuccess: done(t('shares.passwordRemoved')),
  });
  const revoke = useMutation({
    mutationFn: () => shareApi.revoke(share.id),
    onSuccess: done(t('shares.revoked')),
  });
  const details = [
    showTarget ? `${t(`shares.kinds.${share.kind}`)}: ${share.targetName}` : null,
    t('shares.views', { count: share.viewCount }),
    share.hasPassword ? t('shares.withPassword') : null,
    share.expiresAt ? t('shares.expiresOn', { date: formatDate(share.expiresAt) }) : null,
    t('shares.createdOn', { date: formatDate(share.createdAt) }),
  ].filter(Boolean);

  return (
    <li className="flex flex-col gap-2 py-3">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="truncate font-mono text-xs text-accent underline"
      >
        {url}
      </a>
      <p className="text-sm text-muted">{details.join(' · ')}</p>
      <ErrorAlert error={removePassword.error ?? revoke.error} />
      {asking ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-md border border-danger bg-danger-bg p-3 text-sm"
        >
          <p>{t('shares.revokeQuestion', { name })}</p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(false);
              }}
            >
              {t('shares.cancel')}
            </Button>
            <Button
              className="bg-danger text-bg"
              disabled={revoke.isPending}
              onClick={() => {
                revoke.mutate();
              }}
            >
              {t('shares.revoke')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-x-2 gap-y-1 [&>button]:whitespace-nowrap">
          <Button
            variant="secondary"
            className="px-3 py-1.5"
            aria-label={t('shares.copyLabel', { name })}
            onClick={() => {
              void navigator.clipboard.writeText(url).then(
                () => {
                  toast(t('shares.copied'));
                },
                () => undefined,
              );
            }}
          >
            {t('shares.copy')}
          </Button>
          {share.hasPassword ? (
            <Button
              variant="ghost"
              className="px-3 py-1.5"
              disabled={removePassword.isPending}
              onClick={() => {
                removePassword.mutate();
              }}
            >
              {t('shares.removePassword')}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            className="px-3 py-1.5 text-danger"
            aria-label={t('shares.revokeLabel', { name })}
            onClick={() => {
              setAsking(true);
            }}
          >
            {t('shares.revoke')}
          </Button>
        </div>
      )}
    </li>
  );
}
