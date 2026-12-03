import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { install, isIos, isStandalone, usePwa } from '../lib/pwa.js';
import { Button } from './Button.js';
import { isDesktop } from '../lib/desktop.js';

/** Settings section: install Hort as an app (button where the browser offers it, else a hint). */
export function InstallSection() {
  const { t } = useTranslation();
  const { canInstall } = usePwa();
  // Environment checks once per mount; render stays pure.
  const [env] = useState(() => ({ standalone: isStandalone(), ios: isIos() }));
  if (isDesktop) return null;
  const text = env.standalone
    ? t('pwa.installed')
    : canInstall
      ? t('pwa.installIntro')
      : env.ios
        ? t('pwa.iosHint')
        : t('pwa.otherHint');

  return (
    <section
      id="install"
      aria-labelledby="install-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="install-title" className="text-lg font-semibold">
        {t('pwa.title')}
      </h2>
      <p className="text-sm text-muted">{text}</p>
      {canInstall && !env.standalone ? (
        <Button
          className="self-start"
          onClick={() => {
            void install();
          }}
        >
          {t('pwa.install')}
        </Button>
      ) : null}
    </section>
  );
}
