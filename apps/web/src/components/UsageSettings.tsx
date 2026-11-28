import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

/** Settings section for usage tracking (ADR 0049): how often and when links are opened. */
export function UsageSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const settings = useQuery(settingsQuery);
  // The new value shows at once (a controlled checkbox would otherwise snap back until saved).
  const [pending, setPending] = useState<boolean | null>(null);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => updateSettings({ trackOpens: enabled }),
    onSettled: () => {
      setPending(null);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.all, data);
      toast(t('usage.saved'));
    },
  });

  return (
    <section
      aria-labelledby="usage-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="usage-title" className="text-lg font-semibold">
        {t('usage.title')}
      </h2>
      <ErrorAlert error={settings.error ?? toggle.error} />
      <p className="text-sm text-muted">{t('usage.intro')}</p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={pending ?? settings.data?.trackOpens ?? true}
          disabled={toggle.isPending || !settings.data}
          onChange={(event) => {
            setPending(event.target.checked);
            toggle.mutate(event.target.checked);
          }}
        />
        {t('usage.trackOpens')}
      </label>
    </section>
  );
}
