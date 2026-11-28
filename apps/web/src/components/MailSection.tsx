import { MAIL_DIGESTS, MAIL_SECURITY, type MailSettings, type MailTestResult } from '@hort/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { authKeys, authStatusQuery } from '../api/auth.js';
import { api, unwrap } from '../api/client.js';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';

const box = 'flex flex-col gap-4 rounded-xl border border-border bg-surface p-6';
const mailSettingsQuery = queryOptions({
  queryKey: ['admin-mail'] as const,
  queryFn: ({ signal }): Promise<MailSettings> => unwrap(api.GET('/admin/mail', { signal })),
});

/** Personal e-mail digest (ADR 0065); only shown when the admin set up e-mail. */
export function NotificationSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const status = useQuery(authStatusQuery).data;
  const settings = useQuery(settingsQuery).data;
  const save = useMutation({
    mutationFn: (mailDigest: (typeof MAIL_DIGESTS)[number]) => updateSettings({ mailDigest }),
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.all, data);
      toast(t('mail.saved'));
    },
  });
  if (!status?.mailEnabled) return null;
  return (
    <section aria-labelledby="notifications-title" className={box}>
      <h2 id="notifications-title" className="text-lg font-semibold">
        {t('mail.notificationsTitle')}
      </h2>
      <ErrorAlert error={save.error} />
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {t('mail.digest')}
        </label>
        <select
          id={id}
          value={settings?.mailDigest ?? 'off'}
          disabled={!settings || save.isPending}
          onChange={(event) => {
            save.mutate(event.target.value as (typeof MAIL_DIGESTS)[number]);
          }}
          className="self-start rounded-md border border-border bg-bg px-3 py-1.5 text-sm"
        >
          {MAIL_DIGESTS.map((value) => (
            <option key={value} value={value}>
              {t(`mail.digests.${value}`)}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted">{t('mail.digestHint')}</p>
      </div>
    </section>
  );
}

/** Admin: SMTP server for the whole instance (ADR 0065). */
export function MailAdminSection() {
  const settings = useQuery(mailSettingsQuery);
  return settings.data ? (
    <MailAdminForm key={String(settings.dataUpdatedAt)} settings={settings.data} />
  ) : null;
}

function MailAdminForm({ settings }: { settings: MailSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const securityId = useId();
  const [draft, setDraft] = useState(settings);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [test, setTest] = useState<MailTestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<MailSettings>) => {
    setDraft((current) => ({ ...current, ...change }));
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { hasPassword: _hasPassword, ...rest } = draft;
    const body = password ? { ...rest, password } : rest;
    unwrap(api.PUT('/admin/mail', { body }))
      .then(async (saved) => {
        queryClient.setQueryData(mailSettingsQuery.queryKey, saved);
        setPassword('');
        await queryClient.invalidateQueries({ queryKey: authKeys.status });
        toast(t('mail.adminSaved'));
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const runTest = () => {
    setTest(null);
    setError(null);
    unwrap(api.POST('/admin/mail/test')).then(setTest, (caught: unknown) => {
      setError(caught);
    });
  };

  return (
    <form onSubmit={submit} aria-labelledby="mail-admin-title" className={box} noValidate>
      <h2 id="mail-admin-title" className="text-lg font-semibold">
        {t('mail.adminTitle')}
      </h2>
      <p className="text-sm text-muted">{t('mail.adminIntro')}</p>
      <ErrorAlert error={error} />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => {
            set({ enabled: event.target.checked });
          }}
        />
        {t('mail.enabled')}
      </label>
      <TextField
        label={t('mail.host')}
        value={draft.host}
        onChange={(event) => {
          set({ host: event.target.value });
        }}
      />
      <TextField
        label={t('mail.port')}
        type="number"
        inputMode="numeric"
        value={String(draft.port)}
        onChange={(event) => {
          set({ port: Number(event.target.value) || 0 });
        }}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={securityId} className="text-sm font-medium">
          {t('mail.security')}
        </label>
        <select
          id={securityId}
          value={draft.security}
          onChange={(event) => {
            set({ security: event.target.value as (typeof MAIL_SECURITY)[number] });
          }}
          className="self-start rounded-md border border-border bg-bg px-3 py-1.5 text-sm"
        >
          {MAIL_SECURITY.map((value) => (
            <option key={value} value={value}>
              {t(`mail.securities.${value}`)}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label={t('mail.username')}
        value={draft.username}
        autoComplete="off"
        onChange={(event) => {
          set({ username: event.target.value });
        }}
      />
      <TextField
        label={t('mail.password')}
        type="password"
        autoComplete="new-password"
        value={password}
        hint={settings.hasPassword ? t('mail.passwordStored') : undefined}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      <TextField
        label={t('mail.from')}
        hint={t('mail.fromHint')}
        value={draft.from}
        onChange={(event) => {
          set({ from: event.target.value });
        }}
      />
      {test ? (
        <p role="status" className={test.ok ? 'text-sm' : 'text-sm text-danger'}>
          {test.ok
            ? t('mail.testOk', { to: test.to })
            : t('mail.testFailed', { error: test.error ?? '' })}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {t('mail.save')}
        </Button>
        <Button variant="secondary" onClick={runTest}>
          {t('mail.test')}
        </Button>
      </div>
    </form>
  );
}
