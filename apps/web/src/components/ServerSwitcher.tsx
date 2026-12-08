import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { desktop, isDesktop } from '../lib/desktop.js';
import { useDesktopInfo } from '../lib/use-desktop-info.js';
import { ChevronDownIcon } from './icons.js';
import { Menu, MENU_ITEM } from './Menu.js';
import { useToast } from './Toast.js';

/** Switches the app to another server (ADR 0092); the app then starts afresh with its data. */
export function useSwitchServer(): (id: string) => void {
  const { t } = useTranslation();
  const toast = useToast();
  return (id) => {
    desktop.switchServer(id).catch((error: unknown) => {
      console.warn('Could not switch the server', error);
      toast(t('servers.switchFailed'));
    });
  };
}

/**
 * In the header of the desktop and iPhone app with more than one server: which one is active,
 * and a menu to switch – so nothing lands in the wrong place by accident.
 */
export function ServerSwitcher() {
  if (!isDesktop) return null;
  return <Switcher />;
}

function Switcher() {
  const { t } = useTranslation();
  const servers = useDesktopInfo().data?.servers ?? [];
  const switchTo = useSwitchServer();
  const active = servers.find((server) => server.active);
  if (servers.length < 2 || !active) return null;
  return (
    <Menu
      label={t('servers.current', { name: active.name })}
      button={
        <>
          <span className="max-w-32 truncate">{t('servers.current', { name: active.name })}</span>
          <ChevronDownIcon />
        </>
      }
      align="start"
      buttonClassName="flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-surface-muted px-3 text-sm font-medium text-fg-secondary hover:text-fg"
    >
      {(close) => (
        <>
          {servers.map((server) => (
            <button
              key={server.id}
              type="button"
              role="menuitem"
              className={`${MENU_ITEM} justify-between gap-3`}
              onClick={() => {
                close();
                if (!server.active) switchTo(server.id);
              }}
            >
              <span className="truncate">{server.name}</span>
              {server.active ? (
                <span className="text-xs text-muted">{t('servers.active')}</span>
              ) : null}
            </button>
          ))}
          <Link
            to="/settings"
            search={{ section: 'apps' }}
            role="menuitem"
            className={`${MENU_ITEM} text-accent-ink`}
            onClick={() => {
              close();
            }}
          >
            {t('servers.manage')}
          </Link>
        </>
      )}
    </Menu>
  );
}
