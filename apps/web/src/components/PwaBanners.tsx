import { useTranslation } from 'react-i18next';
import { applyUpdate, useOnline, usePwa } from '../lib/pwa.js';
import { useServerReachable } from '../lib/desktop.js';
import { DesktopUpdateBanner } from './DesktopUpdateBanner.js';
import { OutboxBanner } from './OutboxBanner.js';

/** Offline notice and "new version" prompt, shown above everything at the top of the page. */
export function PwaBanners() {
  const { t } = useTranslation();
  const online = useOnline();
  const reachable = useServerReachable();
  const { updateReady } = usePwa();
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex flex-col items-center gap-2 p-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
      <div role="status" className="contents">
        {online ? null : (
          <p className="pointer-events-auto rounded-md border border-border bg-surface px-3 py-2 text-sm shadow">
            {t('pwa.offline')}
          </p>
        )}
        {online && !reachable ? (
          <p className="pointer-events-auto rounded-md border border-border bg-surface px-3 py-2 text-sm shadow">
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
