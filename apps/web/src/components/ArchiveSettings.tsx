import type { UpdateUserSettingsRequest } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  archiveKeys,
  archiveSummaryQuery,
  formatBytes,
  runArchiveBacklog,
} from '../api/archive.js';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';
import { HelpButton } from '../help/HelpButton.js';

/** The "never archive" field; the Wayback setting links to it. */
export const EXCLUDED_DOMAINS_ID = 'archive-excluded-domains';

type Toggle = 'archiveOnSave' | 'archiveRespectNoarchive' | 'archivePdf';
const COUNTS = ['done', 'pending', 'failed', 'skipped', 'none'] as const;
const COUNT_LABEL = {
  done: 'archive.countDone',
  pending: 'archive.countPending',
  failed: 'archive.countFailed',
  skipped: 'archive.countSkipped',
  none: 'archive.countNone',
} as const;

/** Settings section for the page archive (ADR 0032). */
export function ArchiveSettings() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const hintId = useId();
  const summary = useQuery(archiveSummaryQuery);
  const settings = useQuery(settingsQuery);
  // New values show at once (controlled checkboxes would snap back until saved).
  const [pending, setPending] = useState<Partial<Record<Toggle, boolean>>>({});
  const [domains, setDomains] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (changes: UpdateUserSettingsRequest) => updateSettings(changes),
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.all, data);
      setDomains(null);
      toast(t('archive.saved'));
    },
    onSettled: () => {
      setPending({});
    },
  });
  const run = useMutation({
    mutationFn: runArchiveBacklog,
    onSuccess: async (scheduled) => {
      await queryClient.invalidateQueries({ queryKey: archiveKeys.all });
      toast(t('archive.scheduled', { count: scheduled }));
    },
  });

  const data = summary.data;
  const current = settings.data;
  const domainText = domains ?? current?.archiveExcludedDomains.join('\n') ?? '';
  const toggles: [Toggle, string][] = [
    ['archiveOnSave', t('archive.onSave')],
    ['archiveRespectNoarchive', t('archive.respectNoarchive')],
    ['archivePdf', t('archive.pdfOption')],
  ];

  return (
    <section
      id="archive-settings"
      aria-labelledby="archive-settings-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="archive-settings-title" className="text-lg font-semibold">
          {t('archive.settingsTitle')}
        </h2>
        <HelpButton topic="archive" label={t('archive.settingsTitle')} />
      </div>
      <ErrorAlert error={summary.error ?? settings.error ?? save.error ?? run.error} />
      {data && !data.available ? (
        <p className="text-sm text-muted">{t('archive.unavailable')}</p>
      ) : null}
      {data?.available && current ? (
        <>
          <p className="text-sm text-muted">{t('archive.settingsIntro')}</p>
          {toggles.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={pending[key] ?? current[key]}
                disabled={save.isPending}
                onChange={(event) => {
                  setPending({ [key]: event.target.checked });
                  save.mutate({ [key]: event.target.checked });
                }}
              />
              {label}
            </label>
          ))}
          <form
            className="flex flex-col gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate({
                archiveExcludedDomains: domainText
                  .split(/[\s,]+/)
                  .map((domain) => domain.trim())
                  .filter(Boolean),
              });
            }}
          >
            <label htmlFor={EXCLUDED_DOMAINS_ID} className="text-sm font-medium">
              {t('archive.excluded')}
            </label>
            <textarea
              id={EXCLUDED_DOMAINS_ID}
              rows={3}
              value={domainText}
              aria-describedby={hintId}
              onChange={(event) => {
                setDomains(event.target.value);
              }}
              className="max-w-md rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-sm"
            />
            <p id={hintId} className="text-sm text-muted">
              {t('archive.excludedHint')}
            </p>
            <Button
              type="submit"
              variant="secondary"
              className="self-start px-3 py-1.5"
              disabled={save.isPending || domains === null}
            >
              {t('archive.saveExcluded')}
            </Button>
          </form>
          <dl
            aria-label={t('archive.summaryLabel')}
            className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3"
          >
            {COUNTS.map((state) => (
              <div key={state} className="flex justify-between gap-2">
                <dt className="text-muted">{t(COUNT_LABEL[state])}</dt>
                <dd className="font-medium tabular-nums">{data.counts[state]}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted">
            {t('archive.used', { size: formatBytes(data.bytes, i18n.language) })}
          </p>
          <div className="flex flex-col gap-1">
            <Button
              variant="secondary"
              className="self-start px-3 py-1.5"
              disabled={run.isPending}
              onClick={() => {
                run.mutate();
              }}
            >
              {t('archive.runBacklog')}
            </Button>
            <p className="text-sm text-muted">{t('archive.backlogHint')}</p>
          </div>
        </>
      ) : null}
    </section>
  );
}
