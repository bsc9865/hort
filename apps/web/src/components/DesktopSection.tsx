import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  acceleratorFromEvent,
  desktop,
  desktopInfo,
  formatAccelerator,
  isDesktop,
} from '../lib/desktop.js';
import {
  checkForUpdate,
  installUpdate,
  setAutoCheck,
  useDesktopUpdate,
} from '../lib/desktop-update.js';
import { isApple } from '../lib/hotkeys.js';
import { Button } from './Button.js';
import { useToast } from './Toast.js';

const infoKey = ['desktop-info'] as const;

/** Settings of the desktop app itself (ADR 0083): server, quick-find hotkey, autostart. */
export function DesktopSection() {
  if (!isDesktop) return null;
  return <DesktopSettings />;
}

function DesktopSettings() {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const info = useQuery({
    queryKey: infoKey,
    queryFn: () => desktopInfo(true),
    networkMode: 'always',
    // App settings, not server data: never stored with the offline cache.
    meta: { persist: false },
  });
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const apple = isApple();

  // The tray menu can change autostart too.
  useEffect(() => {
    let stop: (() => void) | undefined;
    void desktop
      .listen('hort://autostart-changed', () => {
        void queryClient.invalidateQueries({ queryKey: infoKey });
      })
      .then((unlisten) => {
        stop = unlisten;
      });
    return () => stop?.();
  }, [queryClient]);

  if (!info.data) return null;
  const { serverUrl, shortcut, defaultShortcut, autostart, version, mobile } = info.data;

  const saveShortcut = (next: string | null) => {
    setError(null);
    desktop.setShortcut(next).then(
      async () => {
        await queryClient.invalidateQueries({ queryKey: infoKey });
        toast(t('desktop.settings.shortcutSaved'));
      },
      (caught: unknown) => {
        setError(
          caught === 'taken'
            ? t('desktop.settings.shortcutTaken')
            : t('desktop.settings.shortcutInvalid'),
        );
      },
    );
  };
  const onRecordKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setRecording(false);
      return;
    }
    if (event.key === 'Tab') return;
    event.preventDefault();
    const accelerator = acceleratorFromEvent(event, apple);
    if (!accelerator) return;
    setRecording(false);
    saveShortcut(accelerator);
  };

  return (
    <section
      aria-labelledby="desktop-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="desktop-title" className="text-lg font-semibold">
        {mobile ? t('desktop.settings.titleMobile') : t('desktop.settings.title')}
      </h2>
      <div className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{t('desktop.settings.server')}</span>
        <span className="flex flex-wrap items-center gap-3">
          <span className="text-muted">{serverUrl}</span>
          <Link to="/connect" className="text-accent underline">
            {t('desktop.connect.change')}
          </Link>
        </span>
      </div>
      {/* Computers only: the iPhone app has no hotkey, autostart or self-updates (ADR 0087). */}
      {mobile ? null : (
        <>
          <div className="flex flex-col gap-2 text-sm">
            <span id="desktop-shortcut" className="font-medium">
              {t('desktop.settings.shortcut')}
            </span>
            <p className="text-muted">{t('desktop.settings.shortcutHint')}</p>
            <div className="flex flex-wrap items-center gap-3">
              <kbd className="rounded border border-border bg-bg px-2 py-1 font-mono">
                {formatAccelerator(shortcut, apple, t('desktop.settings.ctrlKey'))}
              </kbd>
              <Button
                variant="secondary"
                aria-describedby="desktop-shortcut"
                onClick={() => {
                  setError(null);
                  setRecording(true);
                }}
                onKeyDown={recording ? onRecordKey : undefined}
                onBlur={() => {
                  setRecording(false);
                }}
              >
                {recording
                  ? t('desktop.settings.shortcutRecording')
                  : t('desktop.settings.shortcutChange')}
              </Button>
              {shortcut !== defaultShortcut ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    saveShortcut(null);
                  }}
                >
                  {t('desktop.settings.shortcutReset')}
                </Button>
              ) : null}
            </div>
            {error ? (
              <p role="alert" className="text-danger">
                {error}
              </p>
            ) : null}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={autostart}
              onChange={(event) => {
                desktop.setAutostart(event.target.checked).then(
                  () => queryClient.invalidateQueries({ queryKey: infoKey }),
                  () => {
                    setError(t('desktop.settings.autostartFailed'));
                  },
                );
              }}
            />
            {t('desktop.settings.autostart')}
          </label>
          <UpdateSettings />
        </>
      )}
      <p className="text-xs text-muted">{t('desktop.settings.version', { version })}</p>
    </section>
  );
}

/** Automatic update checks and "Check for updates" (ADR 0085). */
function UpdateSettings() {
  const { t } = useTranslation();
  const update = useDesktopUpdate();
  let status: string | null = null;
  if (update.error === 'check') status = t('desktop.update.checkFailed');
  else if (update.error === 'install') status = t('desktop.update.installFailed');
  else if (update.available)
    status = t('desktop.update.available', { version: update.available.version });
  else if (update.upToDate) status = t('desktop.update.upToDate');
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={update.autoCheck === true}
          onChange={(event) => void setAutoCheck(event.target.checked)}
        />
        {t('desktop.update.auto')}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          disabled={update.checking || update.installing !== false}
          onClick={() => void checkForUpdate()}
        >
          {update.checking ? t('desktop.update.checking') : t('desktop.update.check')}
        </Button>
        {update.available && !update.installing ? (
          <Button onClick={() => void installUpdate()}>{t('desktop.update.install')}</Button>
        ) : null}
        {update.installing ? (
          <span>
            {update.installing.percent === null
              ? t('desktop.update.downloadingUnknown')
              : t('desktop.update.downloading', { percent: update.installing.percent })}
          </span>
        ) : null}
      </div>
      {status ? (
        <p role="status" className={update.error ? 'text-danger' : 'text-muted'}>
          {status}
        </p>
      ) : null}
    </div>
  );
}
