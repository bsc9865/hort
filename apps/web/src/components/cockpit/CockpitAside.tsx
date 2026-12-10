import type { Bookmark } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { updateBookmark } from '../../api/bookmarks.js';
import { linkCheckSummaryQuery } from '../../api/link-checks.js';
import { rediscoverKeys, rediscoverQuery } from '../../api/rediscover.js';
import { cleanupSuggestionsQuery, usageSuggestionsQuery } from '../../api/usage.js';
import { openTracking } from '../../lib/opens.js';
import { hostname } from '../../lib/url.js';
import { useToast } from '../Toast.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Rediscover" next to the cockpit (docs/DESIGN.md): one old find, tidy-up hints, link checks. */
export function CockpitAside({ className }: { className: string }) {
  const { t } = useTranslation();
  return (
    <aside aria-label={t('cockpit.side.label')} className={className}>
      <RediscoverCard />
      <SuggestionsCard />
      <LinkCheckLine />
    </aside>
  );
}

function RediscoverCard() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const rediscover = useQuery(rediscoverQuery(0));
  const remind = useMutation({
    mutationFn: (bookmark: Bookmark) =>
      updateBookmark(bookmark.id, { remindAt: new Date(Date.now() + 7 * DAY_MS).toISOString() }),
    onSuccess: async () => {
      toast(t('cockpit.side.reminded'));
      await queryClient.invalidateQueries({ queryKey: rediscoverKeys.all });
    },
  });
  const data = rediscover.data;
  const onThisDay = data?.onThisDay[0];
  const pick = onThisDay ?? data?.random[0];
  if (!pick) return null;
  const years = onThisDay
    ? new Date().getFullYear() - new Date(onThisDay.createdAt).getFullYear()
    : 0;
  const saved = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' }).format(
    new Date(pick.createdAt),
  );
  return (
    <section className="rounded-xl bg-amber-soft p-5 text-amber-ink">
      <p className="mb-1 text-xs font-semibold tracking-[0.06em] uppercase">
        {onThisDay ? t('cockpit.side.onThisDay', { count: years }) : t('cockpit.side.random')}
      </p>
      <h2 className="mb-1.5 line-clamp-3 font-display text-xl leading-tight font-bold text-fg">
        {pick.title || hostname(pick.url)}
      </h2>
      <p className="mb-3.5 text-sm">
        {t('cockpit.side.savedOn', { date: saved })} · {hostname(pick.url)}
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={pick.url}
          target="_blank"
          rel="noopener noreferrer"
          {...openTracking(pick.id)}
          className="inline-flex min-h-11 items-center rounded-md bg-fg px-4 text-sm font-semibold text-bg"
        >
          {t('cockpit.side.open')}
          <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
        </a>
        <button
          type="button"
          disabled={remind.isPending}
          onClick={() => {
            remind.mutate(pick);
          }}
          className="inline-flex min-h-11 items-center rounded-md border border-amber-ink/30 px-4 text-sm"
        >
          {t('cockpit.side.remindLater')}
        </button>
      </div>
    </section>
  );
}

function SuggestionsCard() {
  const { t } = useTranslation();
  const usage = useQuery(usageSuggestionsQuery);
  const cleanup = useQuery(cleanupSuggestionsQuery);
  const items: { key: string; tint: string; icon: string; text: string; action: string }[] = [];
  if (usage.data && usage.data.catalogTotal > 0) {
    items.push({
      key: 'catalog',
      tint: 'bg-surface-muted text-fg-secondary',
      icon: 'M21 8v13H3V8M1 3h22v5H1zM10 12h4',
      text: t('cockpit.side.catalog', {
        count: usage.data.catalogTotal,
        months: usage.data.catalogMonths,
      }),
      action: t('cockpit.side.catalogAction'),
    });
  }
  const often = usage.data?.cockpit[0];
  if (often) {
    items.push({
      key: 'cockpit',
      tint: 'bg-accent-soft text-accent-ink',
      icon: 'M7 17 17 7M8 7h9v9',
      text: t('cockpit.side.often', { title: often.title || hostname(often.url) }),
      action: t('cockpit.side.oftenAction'),
    });
  }
  if (cleanup.data && cleanup.data.duplicateGroups > 0) {
    items.push({
      key: 'duplicates',
      tint: 'bg-warn-soft text-warn-ink',
      icon: 'M8 4h8M9 4v6l-5 9h16l-5-9V4',
      text: t('cockpit.side.duplicates', { count: cleanup.data.duplicateGroups }),
      action: t('cockpit.side.duplicatesAction'),
    });
  }
  if (items.length === 0) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <h2 className="mb-1 font-sans text-[0.9375rem] font-semibold tracking-normal">
        {t('cockpit.side.suggestions')}
      </h2>
      <p className="mb-3.5 text-[0.8125rem] text-muted">{t('cockpit.side.suggestionsHint')}</p>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.key} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={`flex size-8 shrink-0 items-center justify-center rounded-[0.625rem] ${item.tint}`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="size-4"
              >
                <path d={item.icon} />
              </svg>
            </span>
            <span className="flex-1 text-sm leading-snug">
              {item.text} – <strong className="font-semibold">{item.action}</strong>
            </span>
          </li>
        ))}
      </ul>
      <Link
        to="/tidy"
        className="mt-4 flex min-h-11 w-full items-center justify-center rounded-md border border-border bg-bg text-sm font-semibold"
      >
        {t('cockpit.side.seeAll')}
      </Link>
    </section>
  );
}

function LinkCheckLine() {
  const { t } = useTranslation();
  const summary = useQuery(linkCheckSummaryQuery);
  const data = summary.data;
  if (!data?.available || !data.enabled) return null;
  const { counts } = data;
  const checked = counts.ok + counts.redirect + counts.broken + counts.failing + counts.blocked;
  if (checked === 0) return null;
  const broken = counts.broken + counts.failing;
  return (
    <p className="flex items-center gap-2 text-[0.8125rem] text-muted">
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${broken > 0 ? 'bg-amber' : 'bg-success'}`}
      />
      {t('cockpit.side.linkChecks', { count: checked })}
      {broken > 0
        ? ` · ${t('cockpit.side.broken', { count: broken })}`
        : ` – ${t('cockpit.side.allReachable')}`}
    </p>
  );
}
