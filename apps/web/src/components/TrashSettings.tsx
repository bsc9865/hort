import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

const CHOICES = [7, 14, 30, 90, 365, 0] as const;

/** Settings section: after how many days the trash is emptied automatically. */
export function TrashSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const selectId = useId();
  const hintId = useId();
  const settings = useQuery(settingsQuery);
  const save = useMutation({
    mutationFn: (days: number) => updateSettings({ trashRetentionDays: days }),
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.all, data);
      toast(t('trash.saved'));
    },
  });
  const current = settings.data?.trashRetentionDays;
  // Keep a value set through the API visible even if it is not one of the presets.
  const choices =
    current === undefined || (CHOICES as readonly number[]).includes(current)
      ? CHOICES
      : [...CHOICES, current];

  return (
    <section
      id="trash-settings"
      aria-labelledby="trash-settings-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="trash-settings-title" className="text-lg font-semibold">
        {t('trash.settingsTitle')}
      </h2>
      <ErrorAlert error={settings.error ?? save.error} />
      <div className="flex flex-col gap-1">
        <label htmlFor={selectId} className="text-sm font-medium">
          {t('trash.retentionLabel')}
        </label>
        <select
          id={selectId}
          aria-describedby={hintId}
          disabled={current === undefined || save.isPending}
          value={current ?? ''}
          onChange={(event) => {
            save.mutate(Number(event.target.value));
          }}
          className="max-w-60 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          {current === undefined ? <option value="">{t('common.loading')}</option> : null}
          {choices.map((days) => (
            <option key={days} value={days}>
              {days === 0 ? t('trash.never') : t('trash.days', { count: days })}
            </option>
          ))}
        </select>
        <p id={hintId} className="text-sm text-muted">
          {t('trash.retentionHint')}
        </p>
      </div>
    </section>
  );
}
