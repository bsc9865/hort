import { useSuspenseQuery } from '@tanstack/react-query';
import { Link, Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { meQuery } from '../api/auth.js';
import { AddItem } from '../components/AddItem.js';
import { Button } from '../components/Button.js';
import { Dialog } from '../components/Dialog.js';
import { SearchBox } from '../components/SearchBox.js';
import { ToastProvider, useToast } from '../components/Toast.js';
import { AddIcon, CockpitIcon, LibraryIcon, SettingsIcon } from '../components/icons.js';
import { isApple, useHotkey, useModHotkey } from '../lib/hotkeys.js';
import { CommandPalette } from '../components/CommandPalette.js';
import { CustomCssLoader } from '../components/AppearanceOptions.js';
import { refreshOfflineIfDue } from '../lib/offline.js';
import { useLogout } from '../lib/use-logout.js';
import { desktopNeedsServer } from '../lib/desktop.js';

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
      <AppLayout />
    </ToastProvider>
  );
}

/** Bottom bar items on small screens (thumb reach); the header nav takes over from md up. */
const bottomItemClass =
  'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium text-muted data-[status=active]:text-accent';

const navLinkClass =
  'rounded-md px-3 py-2 text-sm font-medium text-muted hover:text-fg data-[status=active]:bg-surface data-[status=active]:text-fg';

function AppLayout() {
  const { t } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const openAdd = useCallback(() => {
    setAdding(true);
  }, []);
  const closeAdd = useCallback(() => {
    setAdding(false);
  }, []);
  useHotkey('n', openAdd);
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
      <header className="border-b border-border pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2 md:flex-wrap md:gap-4 md:py-3">
          <Link to="/" className="text-lg font-bold tracking-tight">
            {t('app.name')}
          </Link>
          <nav aria-label={t('nav.main')} className="hidden gap-1 md:flex">
            <Link
              to="/"
              className={navLinkClass}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              {t('nav.cockpit')}
            </Link>
            <Link to="/library" className={navLinkClass}>
              {t('nav.library')}
            </Link>
            <Link to="/settings" className={navLinkClass}>
              {t('nav.settings')}
            </Link>
          </nav>
          <SearchBox />
          <div className="ml-auto hidden items-center gap-3 md:flex">
            <Button
              variant="secondary"
              aria-keyshortcuts="Control+K Meta+K"
              aria-haspopup="dialog"
              onClick={togglePalette}
            >
              {t('palette.open')}
              <kbd
                aria-hidden="true"
                className="ml-2 rounded border border-border px-1 text-xs text-muted"
              >
                {isApple() ? '⌘K' : 'Ctrl K'}
              </kbd>
            </Button>
            <Button aria-keyshortcuts="n" title={t('bookmarks.shortcutHint')} onClick={openAdd}>
              {t('bookmarks.add')}
            </Button>
            {user ? (
              <span className="hidden text-sm text-muted sm:inline">
                {t('auth.signedInAs', { email: user.email })}
              </span>
            ) : null}
            <Button
              variant="secondary"
              disabled={logoutMutation.isPending}
              onClick={() => {
                logoutMutation.mutate();
              }}
            >
              {t('auth.logout')}
            </Button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 pt-6 pb-28 md:pt-8 md:pb-8">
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
        <Link to="/library" className={bottomItemClass}>
          <LibraryIcon />
          {t('nav.library')}
        </Link>
        <button type="button" className={bottomItemClass} onClick={openAdd}>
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
              toast(t('bookmarks.saved'));
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
