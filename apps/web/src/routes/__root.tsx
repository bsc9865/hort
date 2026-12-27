import {
  Link,
  Outlet,
  createRootRouteWithContext,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { PwaBanners } from '../components/PwaBanners.js';
import { RouteAnnouncer } from '../components/RouteAnnouncer.js';
import { ApiRequestError } from '../api/client.js';
import { offlineEnabled } from '../lib/offline.js';
import { useRetryWhenReachable } from '../lib/retry-reachable.js';
import type { RouterContext } from '../router-context.js';

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFound,
  errorComponent: RouteError,
});

function RootLayout() {
  const { t } = useTranslation();
  return (
    <>
      <RouteAnnouncer />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2"
      >
        {t('nav.skipToContent')}
      </a>
      <Outlet />
      <PwaBanners />
    </>
  );
}

function NotFound() {
  const { t } = useTranslation();
  return (
    <main id="main" className="mx-auto max-w-xl px-4 py-16 text-center">
      <h1 className="mb-2 text-2xl font-semibold">{t('pages.notFound.title')}</h1>
      <p className="mb-6 text-muted">{t('pages.notFound.text')}</p>
      <Link to="/" className="text-accent underline">
        {t('nav.notFoundBack')}
      </Link>
    </main>
  );
}

/**
 * A route failed to load, typically because the server is not reachable (offline start of the
 * installed app: the shell comes from the service worker, the data cannot).
 */
function RouteError({ error, reset }: ErrorComponentProps) {
  const { t } = useTranslation();
  const network = error instanceof ApiRequestError && error.code === 'NETWORK';
  const retry = useCallback(() => {
    reset();
    window.location.reload();
  }, [reset]);
  // The text promises to carry on once the server is back: keep asking.
  useRetryWhenReachable(network, retry);
  return (
    <>
      <main id="main" className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="mb-2 text-2xl font-semibold">
          {network ? t('pwa.unreachableTitle') : t('pwa.errorTitle')}
        </h1>
        <p className="mb-6 text-muted">
          {network ? t('pwa.unreachableText') : t('errors.INTERNAL')}
        </p>
        <button
          type="button"
          onClick={retry}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg"
        >
          {t('common.retry')}
        </button>
        {network && offlineEnabled() ? (
          <p className="mt-6">
            <Link to="/offline" className="text-accent underline">
              {t('offline.readOffline')}
            </Link>
          </p>
        ) : null}
      </main>
      <PwaBanners />
    </>
  );
}
