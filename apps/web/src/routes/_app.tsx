import { useSuspenseQuery } from '@tanstack/react-query';
import { Link, Outlet, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { meQuery } from '../api/auth.js';
import { AddItem } from '../components/AddItem.js';
import { useAddBookmarkRequests } from '../lib/add-request.js';
import { AccountMenu } from '../components/AccountMenu.js';
import { Button } from '../components/Button.js';
import { Logo } from '../components/Logo.js';
import { ServerSwitcher } from '../components/ServerSwitcher.js';
import { Dialog } from '../components/Dialog.js';
import { SearchBox } from '../components/SearchBox.js';
import { ToastProvider, useToast } from '../components/Toast.js';
import { DesktopDownloads } from '../components/DesktopDownloads.js';
import { AddIcon, CockpitIcon, LibraryIcon, SettingsIcon } from '../components/icons.js';
import { isApple, useHotkey, useModHotkey } from '../lib/hotkeys.js';
import { CommandPalette } from '../components/CommandPalette.js';
import { CustomCssLoader } from '../components/AppearanceOptions.js';
import { refreshOfflineIfDue } from '../lib/offline.js';
import { useLogout } from '../lib/use-logout.js';
import { desktopNeedsServer } from '../lib/desktop.js';
import { TourHost } from '../help/TourHost.js';

/** Layout for all signed-in pages; redirects to the login page when there is no session. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    if (await desktopNeedsServer()) throw redirect({ to: '/connect' });
    const user = await context.queryClient.query({ ...meQuery, staleTime: 'static' });
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
  },
  component: AppLayoutWithToasts,
});

function AppLayoutWithToasts() {
  // Offline reading (ADR 0079): refresh the kept articles now and then, in the background.
  useEffect(() => {
    refreshOfflineIfDue().catch((error: unknown) => {
      console.warn('Offline articles could not be refreshed', error);
    });
  }, []);
  return (
    <ToastProvider>
      <CustomCssLoader />
      <DesktopDownloads />
      <AppLayout />
    </ToastProvider>
  );
}

/** Bottom bar items on small screens (thumb reach); the header nav takes over from md up. */
const bottomItemClass =
  'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium text-muted data-[status=active]:text-accent-ink';

/** Navigation pills (docs/DESIGN.md): the current page in petrol on a soft tint. */
const navLinkClass =
  'flex min-h-11 items-center rounded-full px-4 text-sm text-fg-secondary hover:bg-surface-muted data-[status=active]:bg-accent-soft data-[status=active]:font-semibold data-[status=active]:text-accent-ink';

function AppLayout() {
  const { t } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  const toast = useToast();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const openAdd = useCallback(() => {
    setAdding(true);
  }, []);
  const closeAdd = useCallback(() => {
    setAdding(false);
  }, []);
  useHotkey('n', openAdd);
  const openHelp = useCallback(() => {
    void navigate({ to: '/help' });
  }, [navigate]);
  useHotkey('?', openHelp);
  useAddBookmarkRequests(openAdd);
  const [palette, setPalette] = useState(false);
  const togglePalette = useCallback(() => {
    setPalette((open) => !open);
  }, []);
  const closePalette = useCallback(() => {
    setPalette(false);
  }, []);
  // Toggles: Ctrl/Cmd+K again closes it (allowed while the palette dialog itself is open).
  useModHotkey('k', togglePalette, palette);
  const logoutMutation = useLogout();

  return (
    <div className="min-h-screen">
      {/* Below the iPhone status bar (iPhone app, PWA on the home screen). */}
      <header className="border-b border-border bg-surface pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-[85rem] items-center gap-3 px-4 py-2 md:flex-wrap md:gap-x-6 md:gap-y-3 md:px-10 md:py-4">
          <Link to="/" className="rounded-md">
            <Logo label={t('app.name')} />
          </Link>
          <ServerSwitcher />
          <nav aria-label={t('nav.main')} className="hidden gap-1 md:flex">
            <Link
              to="/"
              className={navLinkClass}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              {t('nav.cockpit')}
            </Link>
            <Link to="/library" className={navLinkClass} data-tour="library">
              {t('nav.library')}
            </Link>
            <Link to="/settings" className={navLinkClass}>
              {t('nav.settings')}
            </Link>
          </nav>
          <SearchBox />
          <div className="ml-auto hidden items-center gap-3 md:flex">
            <Button
              variant="ghost"
              aria-keyshortcuts="Control+K Meta+K"
              aria-haspopup="dialog"
              data-tour="palette"
              onClick={togglePalette}
            >
              {t('palette.open')}
              <kbd
                aria-hidden="true"
                className="rounded-sm border border-border bg-surface px-1.5 text-xs text-muted"
              >
                {isApple() ? '⌘K' : t('palette.ctrlK')}
              </kbd>
            </Button>
            <Button
              aria-keyshortcuts="n"
              title={t('bookmarks.shortcutHint')}
              data-tour="add"
              onClick={openAdd}
            >
              <AddIcon className="size-4" />
              {t('bookmarks.add')}
            </Button>
            {user ? (
              <AccountMenu
                email={user.email}
                signingOut={logoutMutation.isPending}
                onSignOut={() => {
                  logoutMutation.mutate();
                }}
              />
            ) : null}
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[85rem] px-4 pt-6 pb-28 md:px-10 md:pt-8 md:pb-12">
        <TourHost />
        <Outlet />
      </main>
      <nav
        aria-label={t('nav.main')}
        className="fixed inset-x-0 bottom-0 z-10 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <Link
          to="/"
          className={bottomItemClass}
          activeOptions={{ exact: true, includeSearch: false }}
        >
          <CockpitIcon />
          {t('nav.cockpit')}
        </Link>
        <Link to="/library" className={bottomItemClass} data-tour="library">
          <LibraryIcon />
          {t('nav.library')}
        </Link>
        <button type="button" className={bottomItemClass} data-tour="add" onClick={openAdd}>
          <AddIcon />
          {t('nav.add')}
        </button>
        <Link to="/settings" className={bottomItemClass}>
          <SettingsIcon />
          {t('nav.settings')}
        </Link>
      </nav>
      <Dialog open={palette} onClose={closePalette} title={t('palette.title')}>
        {palette ? (
          <CommandPalette
            onClose={closePalette}
            onAddBookmark={openAdd}
            onSignOut={() => {
              logoutMutation.mutate();
            }}
          />
        ) : null}
      </Dialog>
      <Dialog open={adding} onClose={closeAdd} title={t('bookmarks.addTitle')}>
        {adding ? (
          <AddItem
            onCancel={closeAdd}
            onSaved={() => {
              closeAdd();
              // The newest bookmark is at the top of the library; the cockpit would not show it.
              toast(t('bookmarks.saved'), {
                action: {
                  label: t('bookmarks.showSaved'),
                  onClick: () => {
                    void navigate({ to: '/library' });
                  },
                },
              });
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
