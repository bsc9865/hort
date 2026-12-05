import { useTranslation } from 'react-i18next';
import { applyUpdate, useOnline, usePwa } from '../lib/pwa.js';
import { isDesktop, useServerReachable } from '../lib/desktop.js';
import { DesktopUpdateBanner } from './DesktopUpdateBanner.js';
import { OutboxBanner } from './OutboxBanner.js';

/**
 * Offline notice and "new version" prompt, above everything near the bottom of the page: clear
 * of the menu, above the phone navigation and the toasts. Notices without buttons let clicks
 * through.
 */
export function PwaBanners() {
  const { t } = useTranslation();
  const online = useOnline();
  const reachable = useServerReachable();
  const { updateReady } = usePwa();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex flex-col-reverse items-center gap-2 px-2 pb-[env(safe-area-inset-bottom)]">
      <div role="status" className="contents">
        {online ? null : (
          <p className="max-w-xl rounded-md border border-border bg-surface px-3 py-2 text-sm shadow">
            {/* The apps keep changes for later (ADR 0086); the browser cannot. */}
            {isDesktop ? t('desktop.offline') : t('pwa.offline')}
          </p>
        )}
        {online && !reachable ? (
          <p className="max-w-xl rounded-md border border-border bg-surface px-3 py-2 text-sm shadow">
            {t('desktop.unreachable')}
          </p>
        ) : null}
      </div>
      {updateReady ? (
        <div
          role="status"
          className="pointer-events-auto flex items-center gap-3 rounded-md border border-accent bg-surface px-3 py-2 text-sm shadow"
        >
          {t('pwa.updateReady')}
          <button
            type="button"
            onClick={applyUpdate}
            className="rounded-md bg-accent px-3 py-1 font-medium text-accent-fg"
          >
            {t('pwa.reload')}
          </button>
        </div>
      ) : null}
      <OutboxBanner />
      <DesktopUpdateBanner />
    </div>
  );
}
