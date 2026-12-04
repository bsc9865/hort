import { useTranslation } from 'react-i18next';
import { desktop, isDesktop } from '../lib/desktop.js';
import {
  RELEASES_URL,
  installUpdate,
  setAutoCheck,
  useDesktopUpdate,
  type UpdateState,
} from '../lib/desktop-update.js';

/**
 * Desktop app (ADR 0085): asks once whether the app may look for updates, and offers a new
 * version when one was found.
 */
export function DesktopUpdateBanner() {
  if (!isDesktop) return null;
  return <UpdateBanner />;
}

function UpdateBanner() {
  const update = useDesktopUpdate();
  return <UpdateNotice update={update} />;
}

const box =
  'pointer-events-auto flex flex-wrap items-center gap-3 rounded-md border border-accent bg-surface px-3 py-2 text-sm shadow';
const primary = 'rounded-md bg-accent px-3 py-1 font-medium text-accent-fg';
const secondary = 'rounded-md border border-border px-3 py-1 font-medium';

export function UpdateNotice({ update }: { update: UpdateState }) {
  const { t } = useTranslation();
  if (!update.ready) return null;
  if (update.autoCheck === null) {
    return (
      <div role="status" className={`${box} max-w-xl`}>
        <span className="min-w-0 flex-1">{t('desktop.update.ask')}</span>
        <span className="flex gap-2">
          <button type="button" className={primary} onClick={() => void setAutoCheck(true)}>
            {t('desktop.update.askYes')}
          </button>
          <button type="button" className={secondary} onClick={() => void setAutoCheck(false)}>
            {t('desktop.update.askNo')}
          </button>
        </span>
      </div>
    );
  }
  if (!update.available) return null;
  if (update.installing) {
    const { percent } = update.installing;
    return (
      <div role="status" className={box}>
        {percent === null
          ? t('desktop.update.downloadingUnknown')
          : t('desktop.update.downloading', { percent })}
      </div>
    );
  }
  return (
    <div role="status" className={`${box} max-w-xl`}>
      <span className="min-w-0 flex-1">
        {update.error === 'install'
          ? t('desktop.update.installFailed')
          : t('desktop.update.available', { version: update.available.version })}
      </span>
      <span className="flex gap-2">
        <button type="button" className={primary} onClick={() => void installUpdate()}>
          {t('desktop.update.install')}
        </button>
        {update.error === 'install' ? (
          <button
            type="button"
            className={secondary}
            onClick={() => void desktop.openExternal(RELEASES_URL)}
          >
            {t('desktop.update.releasePage')}
          </button>
        ) : null}
      </span>
    </div>
  );
}
