import {
  MAIL_DIGESTS,
  MAIL_SECURITY,
  type InboxSettings,
  type MailSettings,
  type MailTestResult,
} from '@hort/shared';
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
import { HelpButton } from '../help/HelpButton.js';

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
      <div className="flex items-center justify-between gap-2">
        <h2 id="mail-admin-title" className="text-lg font-semibold">
          {t('mail.adminTitle')}
        </h2>
        <HelpButton topic="adminMail" label={t('mail.adminTitle')} />
      </div>
      <p className="text-sm text-muted">{t('mail.adminIntro')}</p>
      <ErrorAlert
        error={error}
        fields={{
          host: t('mail.host'),
          port: t('mail.port'),
          username: t('mail.username'),
          password: t('mail.password'),
          from: t('mail.from'),
        }}
      />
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

const inboxQuery = queryOptions({
  queryKey: ['admin-mail-inbox'] as const,
  queryFn: ({ signal }): Promise<InboxSettings> => unwrap(api.GET('/admin/mail/inbox', { signal })),
});
export const myInboxQuery = queryOptions({
  queryKey: ['my-inbox-address'] as const,
  queryFn: ({ signal }) => unwrap(api.GET('/settings/inbox', { signal })),
});

/** Personal "save by e-mail" address (ADR 0066); hidden while the admin has not set it up. */
export function InboxAddressSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const address = useQuery(myInboxQuery).data?.address ?? null;
  const rotate = useMutation({
    mutationFn: () => unwrap(api.POST('/settings/inbox/rotate')),
    onSuccess: (data) => {
      queryClient.setQueryData(myInboxQuery.queryKey, data);
      toast(t('inbox.rotated'));
    },
  });
  if (!address) return null;
  return (
    <section aria-labelledby="inbox-title" className={box}>
      <h2 id="inbox-title" className="text-lg font-semibold">
        {t('inbox.title')}
      </h2>
      <p className="text-sm text-muted">{t('inbox.intro')}</p>
      <ErrorAlert error={rotate.error} />
      <label htmlFor={id} className="text-sm font-medium">
        {t('inbox.address')}
      </label>
      <input
        id={id}
        readOnly
        value={address}
        onFocus={(event) => {
          event.target.select();
        }}
        className="rounded-md border border-border bg-bg px-3 py-2 font-mono text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(address).then(() => {
              toast(t('inbox.copied'));
            });
          }}
        >
          {t('inbox.copy')}
        </Button>
        <Button
          variant="ghost"
          disabled={rotate.isPending}
          onClick={() => {
            rotate.mutate();
          }}
        >
          {t('inbox.rotate')}
        </Button>
      </div>
    </section>
  );
}

/** Admin: the IMAP mailbox for saving by e-mail. */
export function InboxAdminSection() {
  const settings = useQuery(inboxQuery);
  return settings.data ? (
    <InboxAdminForm key={String(settings.dataUpdatedAt)} settings={settings.data} />
  ) : null;
}

function InboxAdminForm({ settings }: { settings: InboxSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState(settings);
  const [password, setPassword] = useState('');
  const save = useMutation({
    mutationFn: () => {
      const { hasPassword: _hasPassword, ...rest } = draft;
      return unwrap(
        api.PUT('/admin/mail/inbox', { body: password ? { ...rest, password } : rest }),
      );
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(inboxQuery.queryKey, saved);
      setPassword('');
      await queryClient.invalidateQueries({ queryKey: myInboxQuery.queryKey });
      toast(t('inbox.adminSaved'));
    },
  });
  const set = (change: Partial<InboxSettings>) => {
    setDraft((current) => ({ ...current, ...change }));
  };
  return (
    <form
      noValidate
      aria-labelledby="inbox-admin-title"
      className={box}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <h2 id="inbox-admin-title" className="text-lg font-semibold">
        {t('inbox.adminTitle')}
      </h2>
      <p className="text-sm text-muted">{t('inbox.adminIntro')}</p>
      <ErrorAlert
        error={save.error}
        fields={{
          host: t('inbox.host'),
          port: t('mail.port'),
          username: t('mail.username'),
          password: t('mail.password'),
          mailbox: t('inbox.mailbox'),
          address: t('inbox.addressLabel'),
        }}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => {
            set({ enabled: event.target.checked });
          }}
        />
        {t('inbox.enabled')}
      </label>
      <TextField
        label={t('inbox.host')}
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
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.tls}
          onChange={(event) => {
            set({ tls: event.target.checked });
          }}
        />
        {t('inbox.tls')}
      </label>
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
        label={t('inbox.mailbox')}
        value={draft.mailbox}
        onChange={(event) => {
          set({ mailbox: event.target.value });
        }}
      />
      <TextField
        label={t('inbox.addressLabel')}
        hint={t('inbox.addressHint')}
        value={draft.address}
        onChange={(event) => {
          set({ address: event.target.value });
        }}
      />
      <Button type="submit" className="self-start" disabled={save.isPending}>
        {t('mail.save')}
      </Button>
    </form>
  );
}
