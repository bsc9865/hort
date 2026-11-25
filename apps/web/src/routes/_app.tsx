import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link, Outlet, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logout, meQuery } from '../api/auth.js';
import { BookmarkForm } from '../components/BookmarkForm.js';
import { Button } from '../components/Button.js';
import { Dialog } from '../components/Dialog.js';
import { SearchBox } from '../components/SearchBox.js';
import { ToastProvider, useToast } from '../components/Toast.js';
import { useHotkey } from '../lib/hotkeys.js';

/** Layout for all signed-in pages; redirects to the login page when there is no session. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const user = await context.queryClient.query({ ...meQuery, staleTime: 'static' });
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
  },
  component: AppLayoutWithToasts,
});

function AppLayoutWithToasts() {
  return (
    <ToastProvider>
      <AppLayout />
    </ToastProvider>
  );
}

const navLinkClass =
  'rounded-md px-3 py-2 text-sm font-medium text-muted hover:text-fg data-[status=active]:bg-surface data-[status=active]:text-fg';

function AppLayout() {
  const { t } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const openAdd = useCallback(() => {
    setAdding(true);
  }, []);
  const closeAdd = useCallback(() => {
    setAdding(false);
  }, []);
  useHotkey('n', openAdd);
  const logoutMutation = useMutation({
    mutationFn: logout,
    onSettled: async () => {
      queryClient.clear();
      await navigate({ to: '/login' });
    },
  });

  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <Link to="/" className="text-lg font-bold tracking-tight">
            {t('app.name')}
          </Link>
          <nav aria-label={t('nav.main')} className="flex gap-1">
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
          <div className="ml-auto flex items-center gap-3">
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
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
      <Dialog open={adding} onClose={closeAdd} title={t('bookmarks.addTitle')}>
        <BookmarkForm
          onCancel={closeAdd}
          onSaved={() => {
            closeAdd();
            toast(t('bookmarks.saved'));
          }}
        />
      </Dialog>
    </div>
  );
}
