import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  OFFLINE_MAX,
  clearOffline,
  offlineEnabled,
  offlineIndex,
  offlineSupported,
  setOfflineEnabled,
  syncOffline,
} from '../lib/offline.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';

/** Settings: keep pinned and unread articles on this device for reading offline (ADR 0079). */
export function OfflineSection() {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(offlineEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const index = useQuery({ queryKey: ['offline-index'], queryFn: offlineIndex, enabled });
  if (!offlineSupported()) return null;

  const refresh = async () => {
    setBusy(true);
    setError(null);
    try {
      queryClient.setQueryData(['offline-index'], await syncOffline());
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (on: boolean) => {
    setOfflineEnabled(on);
    setEnabled(on);
    if (on) {
      void refresh();
    } else {
      void clearOffline().then(() => {
        queryClient.setQueryData(['offline-index'], null);
      });
    }
  };

  const count = index.data?.items.length ?? 0;
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        {t('offline.settingsTitle')}
      </h2>
      <p className="text-sm text-muted">{t('offline.intro', { max: OFFLINE_MAX })}</p>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            toggle(event.target.checked);
          }}
        />
        {t('offline.toggle')}
      </label>
      <ErrorAlert error={error} />
      {enabled ? (
        <>
          <p role="status" className="text-sm">
            {busy ? t('offline.syncing') : t('offline.count', { count })}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void refresh();
              }}
            >
              {t('offline.syncNow')}
            </Button>
            <Link to="/offline" className="text-sm text-accent underline">
              {t('offline.open')}
            </Link>
          </div>
        </>
      ) : null}
    </section>
  );
}
