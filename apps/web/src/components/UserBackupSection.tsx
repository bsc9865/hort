import {
  BACKUP_FREQUENCIES,
  type UserBackup,
  type UserBackupPolicy,
  type UserBackupRun,
} from '@hort/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { api, unwrap } from '../api/client.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';
import { HelpButton } from '../help/HelpButton.js';

const backupQuery = queryOptions({
  queryKey: ['user-backup'] as const,
  queryFn: ({ signal }): Promise<UserBackup> => unwrap(api.GET('/settings/backup', { signal })),
});

/** Why the last run failed, in the reader's language; the technical text only for the rest. */
export function failureText(
  t: TFunction,
  run: Pick<UserBackupRun, 'error' | 'reason' | 'status'>,
): string {
  switch (run.reason) {
    case 'unreachable':
    case 'timeout':
    case 'private_address':
    case 'not_set_up':
      return t(`userBackup.failure.${run.reason}`);
    case 'unauthorized':
    case 'http_status':
      return t(`userBackup.failure.${run.reason}`, { status: run.status ?? 0 });
    case 'other':
    case null:
      return run.error ?? '';
  }
}

const box = 'flex flex-col gap-4 rounded-xl border border-border bg-surface p-6';

/** Settings: your own automatic backup to a WebDAV folder, e.g. Nextcloud (ADR 0093). */
export function UserBackupSection() {
  const { t } = useTranslation();
  const data = useQuery(backupQuery).data;
  if (!data) return null;
  return (
    <section aria-labelledby="user-backup-title" className={box}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="user-backup-title" className="text-lg font-semibold">
          {t('userBackup.title')}
        </h2>
        <HelpButton topic="backup" label={t('userBackup.title')} />
      </div>
      {data.allowed ? (
        <UserBackupForm data={data} />
      ) : (
        <p className="text-sm text-muted">{t('userBackup.notAllowed')}</p>
      )}
    </section>
  );
}

function UserBackupForm({ data }: { data: UserBackup }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const frequencyId = useId();
  const keepId = useId();
  const [enabled, setEnabled] = useState(data.enabled);
  const [url, setUrl] = useState(data.url);
  const [username, setUsername] = useState(data.username);
  const [password, setPassword] = useState('');
  const [frequency, setFrequency] = useState(data.frequency);
  const [keep, setKeep] = useState(data.keep);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PUT('/settings/backup', {
          body: {
            enabled,
            url: url.trim(),
            username,
            frequency,
            keep,
            // Empty field: keep the stored password.
            ...(password === '' ? {} : { password }),
          },
        }),
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(backupQuery.queryKey, saved);
      setPassword('');
      toast(t('userBackup.saved'));
    },
  });
  const run = useMutation({
    mutationFn: () => unwrap(api.POST('/settings/backup/run')),
    onSuccess: () => {
      toast(t('userBackup.started'));
      // The run takes a moment; show its result afterwards.
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: backupQuery.queryKey });
      }, 4000);
    },
  });
  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate();
  };
  const last = data.lastRun;
  const when = last
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(last.at),
      )
    : null;
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('userBackup.intro')}</p>
      <ErrorAlert
        error={save.error ?? run.error}
        fields={{
          url: t('userBackup.url'),
          username: t('userBackup.username'),
          password: t('userBackup.password'),
          keep: t('userBackup.keep'),
        }}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            setEnabled(event.target.checked);
          }}
        />
        {t('userBackup.enabled')}
      </label>
      {/* The connection details only matter once it is switched on (calmer for everyone else). */}
      {enabled ? (
        <>
          <TextField
            label={t('userBackup.url')}
            name="url"
            type="url"
            inputMode="url"
            autoComplete="off"
            value={url}
            hint={t('userBackup.urlHint')}
            onChange={(event) => {
              setUrl(event.target.value);
            }}
          />
          <TextField
            label={t('userBackup.username')}
            name="username"
            autoComplete="off"
            value={username}
            onChange={(event) => {
              setUsername(event.target.value);
            }}
          />
          <TextField
            label={t('userBackup.password')}
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            placeholder={data.hasPassword ? t('userBackup.passwordStored') : ''}
            hint={t('userBackup.passwordHint')}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor={frequencyId} className="text-sm font-medium">
                {t('userBackup.frequency')}
              </label>
              <select
                id={frequencyId}
                value={frequency}
                onChange={(event) => {
                  setFrequency(event.target.value === 'weekly' ? 'weekly' : 'daily');
                }}
                className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
              >
                {BACKUP_FREQUENCIES.map((value) => (
                  <option key={value} value={value}>
                    {t(`userBackup.frequencies.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={keepId} className="text-sm font-medium">
                {t('userBackup.keep')}
              </label>
              <input
                id={keepId}
                type="number"
                min={1}
                max={90}
                value={keep}
                onChange={(event) => {
                  setKeep(Math.min(90, Math.max(1, Number(event.target.value) || 1)));
                }}
                className="w-24 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
              />
            </div>
          </div>
        </>
      ) : null}
      <div role="status" className="text-sm text-muted">
        {last
          ? last.ok
            ? t('userBackup.lastOk', { when, file: last.file ?? '' })
            : t('userBackup.lastFailed', { when, error: failureText(t, last) })
          : t('userBackup.never')}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {t('userBackup.save')}
        </Button>
        <Button
          variant="secondary"
          disabled={run.isPending || data.url === ''}
          onClick={() => {
            run.mutate();
          }}
        >
          {t('userBackup.runNow')}
        </Button>
      </div>
      {data.url === '' ? (
        // Why "Back up now" cannot be pressed yet.
        <p className="-mt-2 text-xs text-muted">{t('userBackup.runNeedsFolder')}</p>
      ) : null}
    </form>
  );
}

const policyQuery = queryOptions({
  queryKey: ['admin-user-backups'] as const,
  queryFn: ({ signal }): Promise<UserBackupPolicy> =>
    unwrap(api.GET('/admin/user-backups', { signal })),
});

/** Administrators: may people set up their own backups? (ADR 0093) */
export function UserBackupAdminSection() {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const policy = useQuery(policyQuery).data;
  const save = useMutation({
    mutationFn: (body: UserBackupPolicy) => unwrap(api.PUT('/admin/user-backups', { body })),
    onSuccess: async (saved) => {
      queryClient.setQueryData(policyQuery.queryKey, saved);
      await queryClient.invalidateQueries({ queryKey: backupQuery.queryKey });
      toast(t('userBackup.policySaved'));
    },
  });
  if (!policy) return null;
  return (
    <section aria-labelledby="user-backup-admin-title" className={box}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="user-backup-admin-title" className="text-lg font-semibold">
          {t('userBackup.adminTitle')}
        </h2>
        <HelpButton topic="adminBackup" label={t('userBackup.adminTitle')} />
      </div>
      <ErrorAlert error={save.error} />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={policy.allowed}
          disabled={save.isPending}
          onChange={(event) => {
            save.mutate({ allowed: event.target.checked });
          }}
        />
        <span>
          {t('userBackup.allow')}
          <span className="block text-xs text-muted">{t('userBackup.allowHint')}</span>
        </span>
      </label>
    </section>
  );
}
