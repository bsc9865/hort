import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { Query, QueryClient } from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSubscribe,
} from '@tanstack/react-query-persist-client';
import i18next from 'i18next';
import { meQuery } from '../api/auth.js';
import { bufferedFetch } from './buffered-fetch.js';
import { desktop, desktopInfo, openLinksOutside, watchReachability } from './desktop.js';
import { adoptSharedLinks, flushOutbox, readChangeFeed, startOutbox } from './outbox.js';
import { watchDesktopUpdates } from './desktop-update.js';

/** Cached data older than this is not shown. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const CACHE_KEY = 'query-cache';

interface RouterLike {
  history: { push: (path: string) => void };
  invalidate: () => Promise<unknown>;
}

/**
 * Desktop app start (ADR 0083): restore what was loaded last time (so the app opens with data
 * even when the server is out of reach), keep the cache up to date, and connect the app's
 * tray menu and quick-find window.
 */
export async function restoreDesktopCache(queryClient: QueryClient): Promise<void> {
  const persister = createAsyncStoragePersister({
    storage: desktop.storage,
    key: CACHE_KEY,
    throttleTime: 2000,
  });
  const { version } = await desktopInfo();
  const options = {
    queryClient,
    persister,
    maxAge: MAX_AGE_MS,
    buster: version,
    dehydrateOptions: {
      shouldDehydrateQuery: (query: Query) =>
        query.state.status === 'success' && query.meta?.persist !== false,
    },
  };
  try {
    await persistQueryClientRestore(options);
  } catch (error) {
    console.warn('The stored data could not be restored', error);
  }
  persistQueryClientSubscribe(options);
}

export function connectDesktop(queryClient: QueryClient, router: RouterLike): void {
  globalThis.fetch = bufferedFetch(globalThis.fetch.bind(globalThis), window.location.href);
  // Only the main window keeps the waiting changes (one writer for the stored queue).
  const main = window.location.pathname !== '/quick';
  openLinksOutside();
  watchReachability(
    main ? () => adoptSharedLinks().then(flushOutbox).then(readChangeFeed) : undefined,
  );
  if (main) void startOutbox(queryClient);
  const sendLabels = () => {
    desktop
      .setLabels({
        open: i18next.t('desktop.tray.open'),
        quickFind: i18next.t('desktop.tray.quickFind'),
        autostart: i18next.t('desktop.tray.autostart'),
        quit: i18next.t('desktop.tray.quit'),
      })
      .catch((error: unknown) => {
        console.warn('Tray menu could not be set', error);
      });
  };
  // Only the main window owns the tray menu.
  if (window.location.pathname !== '/quick') {
    sendLabels();
    watchDesktopUpdates();
    i18next.on('languageChanged', sendLabels);
  }
  void desktop.listen('hort://navigate', (path) => {
    if (typeof path === 'string') router.history.push(path);
  });
  // The stored user may be signed out by now: check once the server is reachable.
  queryClient
    .query({ ...meQuery, staleTime: 0, retry: false })
    .then(async (user) => {
      if (!user) await router.invalidate();
    })
    .catch(() => {
      // Unreachable: keep showing the stored state (desktop.ts watches for the server).
    });
}
