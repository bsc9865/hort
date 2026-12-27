import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { desktop, isDesktop, type SavedDownload } from '../lib/desktop.js';
import { apiDownloadPath } from '../lib/download.js';
import { isApple } from '../lib/hotkeys.js';
import { useToast } from './Toast.js';

/** Tells where the app put a download, with a button to show it in the Finder. */
export function useSavedDownloadToast(): (saved: SavedDownload) => void {
  const { t } = useTranslation();
  const toast = useToast();
  return useCallback(
    (saved: SavedDownload) => {
      const { path, name } = saved;
      if (path === null) {
        toast(t('desktop.download.failed'));
        return;
      }
      toast(t('desktop.download.saved', { name: name ?? path }), {
        action: {
          label: isApple() ? t('desktop.download.revealMac') : t('desktop.download.reveal'),
          onClick: () => {
            desktop.revealDownload(path).catch((error: unknown) => {
              console.warn('The download could not be shown', error);
            });
          },
        },
      });
    },
    [t, toast],
  );
}

/** The message for a download the app could not save (`offline` when the server is away). */
export function downloadErrorKey(
  error: unknown,
): 'desktop.download.offline' | 'desktop.download.failed' {
  return error === 'offline' ? 'desktop.download.offline' : 'desktop.download.failed';
}

/**
 * In the app, `<a download>` links to the server are saved by the app itself (see
 * lib/download.ts); in a browser nothing changes.
 */
export function DesktopDownloads() {
  const { t } = useTranslation();
  const toast = useToast();
  const showSaved = useSavedDownloadToast();

  useEffect(() => {
    if (!isDesktop) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const path = apiDownloadPath(anchor, window.location.href);
      if (path === null) return;
      event.preventDefault();
      toast(t('desktop.download.saving'), { durationMs: 60_000 });
      desktop.downloadApi(path).then(showSaved, (error: unknown) => {
        console.warn('The download failed', error);
        toast(t(downloadErrorKey(error)));
      });
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
    };
  }, [t, toast, showSaved]);

  return null;
}
