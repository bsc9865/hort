import type { OidcSettings, OidcTestResult } from '@hort/shared';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { authKeys } from '../api/auth.js';
import { api, unwrap } from '../api/client.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';
import { HelpButton } from '../help/HelpButton.js';

const box = 'flex flex-col gap-4 rounded-xl border border-border bg-surface p-6';
const oidcSettingsQuery = queryOptions({
  queryKey: ['admin-oidc'] as const,
  queryFn: ({ signal }): Promise<OidcSettings> => unwrap(api.GET('/admin/oidc', { signal })),
});

/** Administrators: single sign-on with OpenID Connect (ADR 0080). */
export function SsoAdminSection() {
  const settings = useQuery(oidcSettingsQuery);
  return settings.data ? (
    <SsoAdminForm key={String(settings.dataUpdatedAt)} settings={settings.data} />
  ) : null;
}

function SsoAdminForm({ settings }: { settings: OidcSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState(settings);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [test, setTest] = useState<OidcTestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<OidcSettings>) => {
    setDraft((current) => ({ ...current, ...change }));
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { hasClientSecret: _has, redirectUri: _uri, ...rest } = draft;
    const body = secret ? { ...rest, clientSecret: secret } : rest;
    unwrap(api.PUT('/admin/oidc', { body }))
      .then(async (saved) => {
        queryClient.setQueryData(oidcSettingsQuery.queryKey, saved);
        setSecret('');
        await queryClient.invalidateQueries({ queryKey: authKeys.status });
        toast(t('sso.saved'));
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
    unwrap(api.POST('/admin/oidc/test')).then(setTest, (caught: unknown) => {
      setError(caught);
    });
  };

  return (
    <form onSubmit={submit} aria-labelledby="sso-admin-title" className={box} noValidate>
      <div className="flex items-center justify-between gap-2">
        <h2 id="sso-admin-title" className="text-lg font-semibold">
          {t('sso.adminTitle')}
        </h2>
        <HelpButton topic="adminSso" label={t('sso.adminTitle')} />
      </div>
      <p className="text-sm text-muted">{t('sso.adminIntro')}</p>
      <ErrorAlert error={error} />
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">{t('sso.redirectUri')}</span>
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded-md border border-border bg-bg px-2 py-1 text-sm break-all">
            {settings.redirectUri}
          </code>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              navigator.clipboard.writeText(settings.redirectUri).then(
                () => {
                  toast(t('sso.copied'));
                },
                (caught: unknown) => {
                  setError(caught);
                },
              );
            }}
          >
            {t('sso.copy')}
          </Button>
        </div>
        <p className="text-sm text-muted">{t('sso.redirectUriHint')}</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => {
            set({ enabled: event.target.checked });
          }}
        />
        {t('sso.enabled')}
      </label>
      <TextField
        label={t('sso.issuer')}
        type="url"
        value={draft.issuer}
        hint={t('sso.issuerHint')}
        onChange={(event) => {
          set({ issuer: event.target.value.trim() });
        }}
      />
      <TextField
        label={t('sso.clientId')}
        value={draft.clientId}
        autoComplete="off"
        onChange={(event) => {
          set({ clientId: event.target.value });
        }}
      />
      <TextField
        label={t('sso.clientSecret')}
        type="password"
        autoComplete="new-password"
        value={secret}
        hint={settings.hasClientSecret ? t('sso.secretStored') : t('sso.secretHint')}
        onChange={(event) => {
          setSecret(event.target.value);
        }}
      />
      <TextField
        label={t('sso.buttonLabel')}
        value={draft.buttonLabel}
        placeholder={t('sso.buttonLabelPlaceholder')}
        onChange={(event) => {
          set({ buttonLabel: event.target.value });
        }}
      />
      <TextField
        label={t('sso.scopes')}
        value={draft.scopes}
        hint={t('sso.scopesHint')}
        onChange={(event) => {
          set({ scopes: event.target.value });
        }}
      />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={draft.ssoOnly}
          onChange={(event) => {
            set({ ssoOnly: event.target.checked });
          }}
        />
        <span>
          {t('sso.ssoOnly')}
          <span className="block text-muted">{t('sso.ssoOnlyHint')}</span>
        </span>
      </label>
      {test ? (
        <p role="status" className={`text-sm ${test.ok ? '' : 'text-danger'}`}>
          {test.ok
            ? t('sso.testOk', { issuer: test.issuer ?? '' })
            : t('sso.testFailed', { error: test.error ?? '' })}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {t('sso.save')}
        </Button>
        <Button type="button" variant="secondary" onClick={runTest}>
          {t('sso.test')}
        </Button>
      </div>
    </form>
  );
}
