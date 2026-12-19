import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { linkCheckKeys, linkCheckSummaryQuery, runLinkChecks } from '../api/link-checks.js';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';
import { EXCLUDED_DOMAINS_ID } from './ArchiveSettings.js';
import { HelpButton } from '../help/HelpButton.js';

const STATES = ['ok', 'broken', 'redirect', 'failing', 'blocked', 'unchecked'] as const;

/** Settings section for the dead link checker (ADR 0029). */
export function LinkCheckSettings() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const summary = useQuery(linkCheckSummaryQuery);
  // The new value shows at once (a controlled checkbox would otherwise snap back until saved).
  const [pending, setPending] = useState<boolean | null>(null);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => updateSettings({ linkCheckEnabled: enabled }),
    onSettled: () => {
      setPending(null);
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(settingsKeys.all, data);
      await queryClient.invalidateQueries({ queryKey: linkCheckKeys.all });
      toast(t('linkCheck.saved'));
    },
  });
  const run = useMutation({
    mutationFn: runLinkChecks,
    onSuccess: async (scheduled) => {
      await queryClient.invalidateQueries({ queryKey: linkCheckKeys.all });
      toast(t('linkCheck.scheduled', { count: scheduled }));
    },
  });
  const data = summary.data;
  const last = data?.lastCheckedAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(data.lastCheckedAt),
      )
    : null;

  return (
    <section
      id="link-check"
      aria-labelledby="link-check-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="link-check-title" className="text-lg font-semibold">
          {t('linkCheck.title')}
        </h2>
        <HelpButton topic="deadLinks" label={t('linkCheck.title')} />
      </div>
      <ErrorAlert error={summary.error ?? toggle.error ?? run.error} />
      {data && !data.available ? (
        <p className="text-sm text-muted">{t('linkCheck.unavailable')}</p>
      ) : null}
      {data?.available ? (
        <>
          <p className="text-sm text-muted">{t('linkCheck.intro')}</p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={pending ?? data.enabled}
              disabled={toggle.isPending}
              onChange={(event) => {
                setPending(event.target.checked);
                toggle.mutate(event.target.checked);
              }}
            />
            {t('linkCheck.enabled')}
          </label>
          <WaybackToggle setting="waybackLookup" />
          <WaybackToggle setting="waybackSave" />
          <dl
            aria-label={t('linkCheck.summaryLabel')}
            className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3"
          >
            {STATES.map((state) => (
              <div key={state} className="flex justify-between gap-2">
                <dt className="text-muted">{t(`linkCheck.${state}`)}</dt>
                <dd className="font-medium tabular-nums">{data.counts[state]}</dd>
              </div>
            ))}
          </dl>
          {last ? (
            <p className="text-sm text-muted">{t('linkCheck.lastChecked', { date: last })}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Link
              to="/library"
              search={{ q: 'is:broken' }}
              className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-bg"
            >
              {t('linkCheck.showBroken')}
            </Link>
            <Link
              to="/library"
              search={{ q: 'is:redirect' }}
              className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-bg"
            >
              {t('linkCheck.showRedirects')}
            </Link>
            {(pending ?? data.enabled) ? (
              <Button
                variant="secondary"
                className="px-3 py-1.5"
                disabled={run.isPending}
                onClick={() => {
                  run.mutate();
                }}
              >
                {t('linkCheck.runAll')}
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}

/**
 * Opt-in Wayback Machine features: looking up dead links (ADR 0061) and sending new bookmarks
 * there to be kept (ADR 0097).
 */
function WaybackToggle({ setting }: { setting: 'waybackLookup' | 'waybackSave' }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const settings = useQuery(settingsQuery);
  const [pending, setPending] = useState<boolean | null>(null);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => updateSettings({ [setting]: enabled }),
    onSettled: () => {
      setPending(null);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(settingsKeys.all, data);
      toast(t('linkCheck.saved'));
    },
  });
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={pending ?? settings.data?.[setting] ?? false}
          disabled={toggle.isPending || !settings.data}
          onChange={(event) => {
            setPending(event.target.checked);
            toggle.mutate(event.target.checked);
          }}
        />
        <span>
          {setting === 'waybackLookup' ? t('linkCheck.wayback') : t('linkCheck.waybackSave')}
          <span className="block text-xs text-muted">
            {setting === 'waybackLookup'
              ? t('linkCheck.waybackHint')
              : t('linkCheck.waybackSaveHint')}
          </span>
        </span>
      </label>
      {setting === 'waybackSave' ? (
        // The exclusion list lives under "Archive" further down (review 3, N-K16).
        <a
          href={`#${EXCLUDED_DOMAINS_ID}`}
          onClick={(event) => {
            const field = document.getElementById(EXCLUDED_DOMAINS_ID);
            if (!field) return;
            event.preventDefault();
            field.scrollIntoView({ block: 'center', behavior: 'smooth' });
            field.focus({ preventScroll: true });
          }}
          className="ml-6 self-start text-xs text-accent-ink underline"
        >
          {t('linkCheck.waybackSaveExcluded')}
        </a>
      ) : null}
    </div>
  );
}
