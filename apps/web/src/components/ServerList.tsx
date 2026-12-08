import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { desktop, desktopInfo, type DesktopServer } from '../lib/desktop.js';
import { desktopInfoKey } from '../lib/use-desktop-info.js';
import { Button } from './Button.js';
import { useSwitchServer } from './ServerSwitcher.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';

/** The servers of the desktop or iPhone app (ADR 0092): switch, rename, remove, add. */
export function ServerList({ servers }: { servers: DesktopServer[] }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2 text-sm">
      <span className="font-medium">{t('desktop.settings.server')}</span>
      <p className="text-muted">{t('servers.intro')}</p>
      <ul aria-label={t('desktop.settings.server')} className="flex flex-col gap-2">
        {servers.map((server) => (
          <ServerRow key={server.id} server={server} />
        ))}
      </ul>
      <Link
        to="/connect"
        search={{ add: true }}
        className="self-start py-2 text-accent-ink underline"
      >
        {t('servers.add')}
      </Link>
    </div>
  );
}

function ServerRow({ server }: { server: DesktopServer }) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const switchTo = useSwitchServer();
  const [mode, setMode] = useState<'view' | 'rename' | 'remove'>('view');
  const [name, setName] = useState(server.name);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    await desktopInfo(true);
    await queryClient.invalidateQueries({ queryKey: desktopInfoKey });
  };

  const rename = () => {
    const next = name.trim();
    if (next === '' || next.length > 60) {
      setError(t('servers.renameInvalid'));
      return;
    }
    setBusy(true);
    desktop.renameServer(server.id, next).then(
      async () => {
        await refresh();
        setBusy(false);
        setMode('view');
        toast(t('servers.renamed'));
      },
      () => {
        setBusy(false);
        setError(t('servers.renameInvalid'));
      },
    );
  };
  const remove = () => {
    setBusy(true);
    desktop.removeServer(server.id).then(
      async () => {
        // Removing the active server restarts the app with the next one.
        await refresh();
        toast(t('servers.removed'));
      },
      (caught: unknown) => {
        console.warn('Could not remove the server', caught);
        setBusy(false);
        toast(t('servers.switchFailed'));
      },
    );
  };

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">{server.name}</span>
        {server.active ? (
          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent-ink">
            {t('servers.active')}
          </span>
        ) : null}
        {server.pending > 0 ? (
          <span className="rounded-full bg-amber-soft px-2 py-0.5 text-xs font-medium text-amber-ink">
            {t('servers.pending', { count: server.pending })}
          </span>
        ) : null}
        <span className="w-full break-all text-muted">{server.url}</span>
      </div>
      {mode === 'rename' ? (
        <form
          noValidate
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            rename();
          }}
        >
          <TextField
            label={t('servers.nameLabel')}
            name="name"
            value={name}
            maxLength={60}
            error={error}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {t('servers.save')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setName(server.name);
                setError(undefined);
                setMode('view');
              }}
            >
              {t('servers.cancel')}
            </Button>
          </div>
        </form>
      ) : mode === 'remove' ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-md border border-danger bg-danger-bg p-3"
        >
          <p>{t('servers.removeQuestion', { name: server.name })}</p>
          {server.pending > 0 ? (
            <p className="font-medium">{t('servers.removePending', { count: server.pending })}</p>
          ) : null}
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setMode('view');
              }}
            >
              {t('servers.cancel')}
            </Button>
            <Button className="bg-danger text-bg" disabled={busy} onClick={remove}>
              {t('servers.removeConfirm')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {server.active ? null : (
            <Button
              variant="secondary"
              aria-label={t('servers.switchLabel', { name: server.name })}
              onClick={() => {
                switchTo(server.id);
              }}
            >
              {t('servers.switch')}
            </Button>
          )}
          <Button
            variant="ghost"
            aria-label={t('servers.renameLabel', { name: server.name })}
            onClick={() => {
              setMode('rename');
            }}
          >
            {t('servers.rename')}
          </Button>
          <Button
            variant="ghost"
            className="text-danger"
            aria-label={t('servers.removeLabel', { name: server.name })}
            onClick={() => {
              setMode('remove');
            }}
          >
            {t('servers.remove')}
          </Button>
        </div>
      )}
    </li>
  );
}
