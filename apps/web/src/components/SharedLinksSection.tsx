import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { sharesQuery } from '../api/shares.js';
import { ErrorAlert } from './ErrorAlert.js';
import { ShareItem } from './ShareManager.js';

/** Settings section: every public link at a glance. */
export function SharedLinksSection() {
  const { t } = useTranslation();
  const shares = useQuery(sharesQuery);
  return (
    <section
      id="shared-links"
      aria-labelledby="shared-links-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="shared-links-title" className="text-lg font-semibold">
        {t('shares.settingsTitle')}
      </h2>
      <p className="text-sm text-muted">{t('shares.settingsIntro')}</p>
      <ErrorAlert error={shares.error} />
      {shares.data?.length === 0 ? <p className="text-sm text-muted">{t('shares.none')}</p> : null}
      {shares.data && shares.data.length > 0 ? (
        <ul aria-label={t('shares.settingsTitle')} className="flex flex-col divide-y divide-border">
          {shares.data.map((share) => (
            <ShareItem key={share.id} share={share} name={share.targetName} showTarget />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
