import { API_TOKEN_PREFIX, type User } from '@hort/shared';
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { HortError, type HortClient } from '../lib/client.js';
import type { PendingPairing } from '../lib/pairing.js';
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
  /**
   * "Connect with Hort" (ADR 0102): remembers a new pairing and opens the server's confirmation
   * page; the background worker finishes it.
   */
  startPairing: (serverUrl: string, name: string) => Promise<void>;
  loadPairing: () => Promise<PendingPairing | null>;
  /** Calls back when the stored connection or pairing changes; returns the unsubscribe. */
  watchPairing: (onChange: () => void) => () => void;
  /** Shown in the token's name, e.g. "Chrome". */
  browserName: string;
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
  /** Waiting for the confirmation in the Hort tab. */
  const [waiting, setWaiting] = useState(false);
  const waitingRef = useRef(false);
  useEffect(() => {
    waitingRef.current = waiting;
  }, [waiting]);

  useEffect(() => {
    void deps.loadConnection().then((stored) => {
      if (!stored) return;
      setConnection(stored);
      setServerUrl(stored.serverUrl);
      setToken(stored.token);
    });
  }, [deps]);

  // The background worker finishes "Connect with Hort"; show its outcome here.
  useEffect(
    () =>
      deps.watchPairing(() => {
        if (!waitingRef.current) return;
        void (async () => {
          const pairing = await deps.loadPairing();
          if (pairing?.error !== undefined) {
            setWaiting(false);
            setError(new HortError(pairing.error as HortError['code'], 0));
            return;
          }
          if (pairing) return;
          const stored = await deps.loadConnection();
          if (!stored) return;
          setWaiting(false);
          setConnection(stored);
          setServerUrl(stored.serverUrl);
          setToken(stored.token);
          try {
            setUser(await deps.createClient(stored).me());
          } catch (caught) {
            setError(caught);
          }
        })();
      }),
    [deps],
  );

  /**
   * Asks for access to the server; must be called synchronously in the gesture, since browsers
   * reject later permission prompts. Resolves to a message when access was not given.
   */
  function askPermission(origin: string): Promise<string | null> {
    // A browser that cannot handle the request throws instead of asking: say so, with its reason.
    let request: Promise<boolean>;
    try {
      request = deps.requestPermission(originPattern(origin));
    } catch (caught) {
      request = Promise.reject(caught instanceof Error ? caught : new Error(String(caught)));
    }
    return request
      .then((ok) => (ok ? null : t('extension.permissionDenied', { origin })))
      .catch((caught: unknown) =>
        t('extension.permissionFailed', {
          origin,
          detail: caught instanceof Error ? caught.message : String(caught),
        }),
      );
  }

  function reset() {
    setError(null);
    setNotice(null);
    setUser(null);
    setWaiting(false);
  }

  async function onPair() {
    const origin = normalizeServerUrl(serverUrl);
    setFieldErrors(origin ? {} : { server: t('extension.serverUrlInvalid') });
    reset();
    if (!origin) return;
    const granted = askPermission(origin);
    setBusy(true);
    try {
      const refused = await granted;
      if (refused !== null) {
        setNotice(refused);
        return;
      }
      setServerUrl(origin);
      await deps.startPairing(origin, t('extension.pairName', { browser: deps.browserName }));
      setWaiting(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // Enter submits with the first button, "Connect with Hort"; "Save and test" names itself.
    const submitter = event.nativeEvent.submitter;
    if (submitter?.dataset.action !== 'token') {
      await onPair();
      return;
    }
    const trimmedToken = token.trim();
    const origin = normalizeServerUrl(serverUrl);
    const errors = {
      ...(origin ? {} : { server: t('extension.serverUrlInvalid') }),
      ...(trimmedToken.startsWith(API_TOKEN_PREFIX) ? {} : { token: t('extension.tokenInvalid') }),
    };
    setFieldErrors(errors);
    reset();
    if (!origin || Object.keys(errors).length > 0) return;

    const granted = askPermission(origin);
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
          <button
            type="submit"
            disabled={busy}
            aria-describedby={`${id}-pair-hint`}
            className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:brightness-95 disabled:opacity-60"
          >
            {t('extension.pair')}
          </button>
          <p id={`${id}-pair-hint`} className="text-sm text-muted">
            {t('extension.pairHint')}
          </p>
        </div>
        {waiting ? (
          <p role="status" className="rounded-md border border-border p-3 text-sm">
            {t('extension.pairWaiting')}
          </p>
        ) : null}
        <h2 className="mt-2 border-t border-border pt-4 text-sm font-semibold">
          {t('extension.tokenHeading')}
        </h2>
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
          data-action="token"
          disabled={busy}
          className="self-start rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-bg disabled:opacity-60"
        >
          {busy && token.trim() !== '' ? t('extension.connecting') : t('extension.connect')}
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
