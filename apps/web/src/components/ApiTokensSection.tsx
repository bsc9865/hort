import type { ApiToken, CreateApiTokenResponse, TokenScope } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tokenApi, tokenKeys, tokensQuery } from '../api/tokens.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';
import { useServerOrigin } from '../lib/server-origin.js';

const EXPIRY_CHOICES = [0, 30, 90, 365] as const;

/** Settings section: create, list and revoke API tokens (for the extension and scripts). */
export function ApiTokensSection() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const tokens = useQuery(tokensQuery);
  const origin = useServerOrigin();
  const [name, setName] = useState('');
  const [scope, setScope] = useState<TokenScope>('write');
  const [expiry, setExpiry] = useState(0);
  const [created, setCreated] = useState<CreateApiTokenResponse | null>(null);
  const create = useMutation({
    mutationFn: () =>
      tokenApi.create({
        name: name.trim() || t('tokens.namePlaceholder'),
        scope,
        expiresInDays: expiry === 0 ? null : expiry,
      }),
    onSuccess: (token) => {
      setCreated(token);
      setName('');
      void queryClient.invalidateQueries({ queryKey: tokenKeys.all });
      toast(t('tokens.created'));
    },
  });
  // E-readers (OPDS, ADR 0103) only need to read: one click makes such a token.
  const createReader = useMutation({
    mutationFn: () =>
      tokenApi.create({ name: t('tokens.opdsTokenName'), scope: 'read', expiresInDays: null }),
    onSuccess: (token) => {
      setCreated(token);
      void queryClient.invalidateQueries({ queryKey: tokenKeys.all });
      toast(t('tokens.created'));
      // The new token shows at the top of the section, far above this button.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- jsdom (tests) has no scrollIntoView
      document.getElementById('api-tokens-title')?.scrollIntoView?.({ block: 'nearest' });
    },
  });
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(value));
  const control = 'rounded-md border border-border bg-surface px-2 py-2 text-sm';

  return (
    <section
      id="api-tokens"
      aria-labelledby="api-tokens-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="api-tokens-title" className="text-lg font-semibold">
        {t('tokens.title')}
      </h2>
      <p className="text-sm text-muted">{t('tokens.intro')}</p>
      <a href="/api-docs" className="self-start text-sm underline">
        {t('apiDocs.navLink')}
      </a>
      <ErrorAlert error={tokens.error ?? create.error ?? createReader.error} />

      {created ? (
        <NewToken
          token={created.token}
          onDone={() => {
            setCreated(null);
          }}
        />
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <TextField
            label={t('tokens.name')}
            placeholder={t('tokens.namePlaceholder')}
            maxLength={100}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            className="min-w-48 flex-1"
          />
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-scope`} className="text-sm font-medium">
              {t('tokens.scope')}
            </label>
            <select
              id={`${id}-scope`}
              value={scope}
              onChange={(event) => {
                setScope(event.target.value === 'read' ? 'read' : 'write');
              }}
              className={control}
            >
              <option value="write">{t('tokens.scopes.write')}</option>
              <option value="read">{t('tokens.scopes.read')}</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-expiry`} className="text-sm font-medium">
              {t('tokens.expires')}
            </label>
            <select
              id={`${id}-expiry`}
              value={expiry}
              onChange={(event) => {
                setExpiry(Number(event.target.value));
              }}
              className={control}
            >
              {EXPIRY_CHOICES.map((days) => (
                <option key={days} value={days}>
                  {days === 0 ? t('tokens.never') : t('tokens.inDays', { count: days })}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={create.isPending}>
            {t('tokens.create')}
          </Button>
        </form>
      )}

      {tokens.data?.length === 0 ? <p className="text-sm text-muted">{t('tokens.none')}</p> : null}
      {tokens.data && tokens.data.length > 0 ? (
        <ul aria-label={t('tokens.listLabel')} className="flex flex-col divide-y divide-border">
          {tokens.data.map((token) => (
            <TokenRow key={token.id} token={token} formatDate={formatDate} />
          ))}
        </ul>
      ) : null}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{t('tokens.floccusTitle')}</summary>
        <div className="mt-2 flex flex-col gap-2 text-muted">
          <p>{t('tokens.floccusIntro')}</p>
          <code className="block overflow-x-auto rounded bg-bg px-2 py-1 text-xs text-fg">
            {`${origin}/dav/bookmarks.xbel`}
          </code>
          <p>{t('tokens.floccusHow')}</p>
        </div>
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{t('tokens.opdsTitle')}</summary>
        <div className="mt-2 flex flex-col gap-2 text-muted">
          <p>{t('tokens.opdsIntro')}</p>
          <code className="block overflow-x-auto rounded bg-bg px-2 py-1 text-xs text-fg">
            {`${origin}/opds`}
          </code>
          <p>{t('tokens.opdsHow')}</p>
          <Button
            variant="secondary"
            className="self-start"
            disabled={createReader.isPending || created !== null}
            onClick={() => {
              createReader.mutate();
            }}
          >
            {t('tokens.opdsCreate')}
          </Button>
        </div>
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{t('tokens.mcpTitle')}</summary>
        <div className="mt-2 flex flex-col gap-2 text-muted">
          <p>{t('tokens.mcpIntro')}</p>
          <code className="block overflow-x-auto rounded bg-bg px-2 py-1 text-xs text-fg">
            {`${origin}/api/mcp`}
          </code>
          <p>{t('tokens.mcpExample')}</p>
          <code className="block overflow-x-auto rounded bg-bg px-2 py-1 text-xs whitespace-pre text-fg">
            {`claude mcp add --transport http hort ${origin}/api/mcp --header "Authorization: Bearer hort_…"`}
          </code>
        </div>
      </details>
    </section>
  );
}

function NewToken({ token, onDone }: { token: string; onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const inputId = useId();
  const noteId = useId();
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-accent bg-bg p-3 text-sm"
    >
      <label htmlFor={inputId} className="font-medium">
        {t('tokens.tokenLabel')}
      </label>
      <p id={noteId}>{t('tokens.copyNote')}</p>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          readOnly
          value={token}
          aria-describedby={noteId}
          onFocus={(event) => {
            event.target.select();
          }}
          className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-xs"
        />
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(token).then(
              () => {
                toast(t('tokens.copied'));
              },
              () => {
                document.getElementById(inputId)?.focus();
              },
            );
          }}
        >
          {t('tokens.copy')}
        </Button>
        <Button onClick={onDone}>{t('tokens.done')}</Button>
      </div>
    </div>
  );
}

function TokenRow({
  token,
  formatDate,
}: {
  token: ApiToken;
  formatDate: (value: string) => string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const revoke = useMutation({
    mutationFn: () => tokenApi.revoke(token.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tokenKeys.all });
      toast(t('tokens.revoked'));
    },
  });
  // Read once per mount; render must stay pure.
  const [now] = useState(Date.now);
  const expired = token.expiresAt !== null && new Date(token.expiresAt).getTime() <= now;
  const details = [
    t('tokens.meta', {
      scope: t(`tokens.scopes.${token.scope}`),
      created: formatDate(token.createdAt),
    }),
    token.lastUsedAt
      ? t('tokens.lastUsed', { date: formatDate(token.lastUsedAt) })
      : t('tokens.neverUsed'),
    expired
      ? t('tokens.expired')
      : token.expiresAt
        ? t('tokens.expiresOn', { date: formatDate(token.expiresAt) })
        : null,
  ].filter(Boolean);

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium break-words">
            {token.name} <code className="text-xs text-muted">{token.prefix}…</code>
          </p>
          <p className={`text-sm ${expired ? 'text-danger' : 'text-muted'}`}>
            {details.join(' · ')}
          </p>
        </div>
        {asking ? null : (
          <Button
            variant="ghost"
            className="text-danger"
            aria-label={t('tokens.revokeLabel', { name: token.name })}
            onClick={() => {
              setAsking(true);
            }}
          >
            {t('tokens.revoke')}
          </Button>
        )}
      </div>
      <ErrorAlert error={revoke.error} />
      {asking ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-md border border-danger bg-danger-bg p-3 text-sm"
        >
          <p>{t('tokens.revokeQuestion', { name: token.name })}</p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(false);
              }}
            >
              {t('tokens.cancel')}
            </Button>
            <Button
              className="bg-danger text-bg"
              disabled={revoke.isPending}
              onClick={() => {
                revoke.mutate();
              }}
            >
              {t('tokens.revoke')}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
