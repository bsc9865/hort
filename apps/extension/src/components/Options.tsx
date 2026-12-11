import { API_TOKEN_PREFIX, type User } from '@hort/shared';
import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { HortClient } from '../lib/client.js';
import { normalizeServerUrl, originPattern, type Connection } from '../lib/settings.js';
import { BrowserSync, type BookmarkSyncDeps } from './BrowserSync.js';
import { ErrorMessage } from './ErrorMessage.js';
import { LogoMark } from './LogoMark.js';

export interface OptionsDeps {
  loadConnection: () => Promise<Connection | null>;
  saveConnection: (connection: Connection) => Promise<void>;
  /** Asks for host permission for the pattern; must run in the click handler (user gesture). */
  requestPermission: (pattern: string) => Promise<boolean>;
  createClient: (connection: Connection) => HortClient;
  openUrl: (url: string) => void;
  /** Browser bookmarks sync (ADR 0070); left out where the browser has no bookmarks API. */
  bookmarkSync?: BookmarkSyncDeps;
}

export function Options({ deps }: { deps: OptionsDeps }) {
  const { t } = useTranslation();
  const id = useId();
  const [serverUrl, setServerUrl] = useState('');
  const [token, setToken] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ server?: string; token?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);

  useEffect(() => {
    void deps.loadConnection().then((stored) => {
      if (!stored) return;
      setConnection(stored);
      setServerUrl(stored.serverUrl);
      setToken(stored.token);
    });
  }, [deps]);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const origin = normalizeServerUrl(serverUrl);
    const trimmedToken = token.trim();
    const errors = {
      ...(origin ? {} : { server: t('extension.serverUrlInvalid') }),
      ...(trimmedToken.startsWith(API_TOKEN_PREFIX) ? {} : { token: t('extension.tokenInvalid') }),
    };
    setFieldErrors(errors);
    setError(null);
    setNotice(null);
    setUser(null);
    if (!origin || Object.keys(errors).length > 0) return;

    // Request first, synchronously in the gesture: browsers reject later permission prompts.
    // A browser that cannot handle the request throws instead of asking: say so, with its reason.
    let request: Promise<boolean>;
    try {
      request = deps.requestPermission(originPattern(origin));
    } catch (caught) {
      request = Promise.reject(caught instanceof Error ? caught : new Error(String(caught)));
    }
    const granted = request
      .then((ok) => (ok ? null : t('extension.permissionDenied', { origin })))
      .catch((caught: unknown) =>
        t('extension.permissionFailed', {
          origin,
          detail: caught instanceof Error ? caught.message : String(caught),
        }),
      );
    setBusy(true);
    try {
      const refused = await granted;
      if (refused !== null) {
        setNotice(refused);
        return;
      }
      const connection = { serverUrl: origin, token: trimmedToken };
      const me = await deps.createClient(connection).me();
      await deps.saveConnection(connection);
      setConnection(connection);
      setServerUrl(origin);
      setUser(me);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const origin = normalizeServerUrl(serverUrl);
  const input =
    'rounded-md border border-border bg-surface px-3 py-2 text-base aria-invalid:border-danger';

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 p-6">
      <h1 className="flex items-center gap-2.5 text-xl font-semibold">
        <LogoMark className="size-8" />
        {t('extension.optionsTitle')}
      </h1>
      <p className="text-sm text-muted">{t('extension.privacy')}</p>
      <form
        noValidate
        onSubmit={(event) => {
          void onSubmit(event);
        }}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-server`} className="text-sm font-medium">
            {t('extension.serverUrl')}
          </label>
          <input
            id={`${id}-server`}
            type="url"
            inputMode="url"
            autoComplete="url"
            value={serverUrl}
            aria-invalid={fieldErrors.server ? true : undefined}
            aria-describedby={`${id}-server-hint`}
            onChange={(event) => {
              setServerUrl(event.target.value);
            }}
            className={input}
          />
          <p
            id={`${id}-server-hint`}
            className={`text-sm ${fieldErrors.server ? 'text-danger' : 'text-muted'}`}
          >
            {fieldErrors.server ?? t('extension.serverUrlHint')}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-token`} className="text-sm font-medium">
            {t('extension.token')}
          </label>
          <input
            id={`${id}-token`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            aria-invalid={fieldErrors.token ? true : undefined}
            aria-describedby={`${id}-token-hint`}
            onChange={(event) => {
              setToken(event.target.value);
            }}
            className={`${input} font-mono`}
          />
          <p
            id={`${id}-token-hint`}
            className={`text-sm ${fieldErrors.token ? 'text-danger' : 'text-muted'}`}
          >
            {fieldErrors.token ?? t('extension.tokenHint')}
          </p>
          {origin ? (
            <button
              type="button"
              onClick={() => {
                deps.openUrl(`${origin}/settings#api-tokens`);
              }}
              className="self-start text-sm text-accent underline"
            >
              {t('extension.createToken')}
            </button>
          ) : null}
        </div>
        <ErrorMessage error={error} />
        {notice ? (
          <p role="alert" className="text-sm text-danger">
            {notice}
          </p>
        ) : null}
        {user ? (
          <p role="status" className="rounded-md border border-accent p-3 text-sm">
            {t('extension.connected', { email: user.email })}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:brightness-95 disabled:opacity-60"
        >
          {busy ? t('extension.connecting') : t('extension.connect')}
        </button>
      </form>
      {deps.bookmarkSync ? (
        <BrowserSync
          deps={deps.bookmarkSync}
          connection={connection}
          createClient={deps.createClient}
        />
      ) : null}
    </main>
  );
}
