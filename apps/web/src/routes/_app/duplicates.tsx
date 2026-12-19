import type { Bookmark, DuplicateGroup } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, duplicatesQuery, mergeBookmarks } from '../../api/bookmarks.js';
import { collectionKeys } from '../../api/collections.js';
import { dashboardKeys } from '../../api/dashboard.js';
import { tagKeys } from '../../api/tags.js';
import { Button } from '../../components/Button.js';
import { Dialog, DIALOG_ACTIONS } from '../../components/Dialog.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { useToast } from '../../components/Toast.js';
import { hostname } from '../../lib/url.js';
import { HelpButton } from '../../help/HelpButton.js';

/** Duplicate finder: bookmarks with the same normalized address, merged into one (ADR 0028). */
export const Route = createFileRoute('/_app/duplicates')({ component: DuplicatesPage });

/** Address without scheme and "www." – what the group is about. */
function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.hostname.replace(/^www\./, '')}${path}${parsed.search}`;
  } catch {
    // Stored URLs are validated, so this is only a fallback for odd legacy data.
    return url;
  }
}

/** After a group disappears, focus the next group's heading (or the page heading). */
function focusAfter(groups: DuplicateGroup[], removed: string) {
  const index = groups.findIndex((group) => group.normalizedUrl === removed);
  const next = groups[index + 1] ?? groups[index - 1];
  requestAnimationFrame(() => {
    const target = next
      ? document.querySelector<HTMLElement>(`[data-group="${CSS.escape(next.normalizedUrl)}"] h2`)
      : document.querySelector<HTMLElement>('#main h1');
    if (!target) return;
    target.tabIndex = -1;
    target.focus();
  });
}

function DuplicatesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useQuery(duplicatesQuery);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const closeConfirm = useCallback(() => {
    setConfirming(false);
  }, []);

  const refresh = () =>
    Promise.all(
      [bookmarkKeys.all, dashboardKeys.all, collectionKeys.all, tagKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  const mergeGroup = async (group: DuplicateGroup, keepId: string) => {
    setError(null);
    const mergeIds = group.items.map((item) => item.id).filter((id) => id !== keepId);
    try {
      const result = await mergeBookmarks(keepId, mergeIds);
      focusAfter(query.data?.groups ?? [], group.normalizedUrl);
      await refresh();
      toast(t('duplicates.merged', { count: result.merged }));
    } catch (caught) {
      setError(caught);
    }
  };

  const mergeAll = async () => {
    const groups = query.data?.groups ?? [];
    setConfirming(false);
    setError(null);
    setProgress({ done: 0, total: groups.length });
    let done = 0;
    try {
      for (const group of groups) {
        await mergeBookmarks(
          group.suggestedKeepId,
          group.items.map((item) => item.id).filter((id) => id !== group.suggestedKeepId),
        );
        done += 1;
        setProgress({ done, total: groups.length });
      }
    } catch (caught) {
      setError(caught);
    } finally {
      setProgress(null);
      await refresh();
      if (done > 0) toast(t('duplicates.mergedAll', { count: done }));
    }
  };

  const groups = query.data?.groups ?? [];
  const total = query.data?.totalGroups ?? 0;

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <Link to="/library" className="self-start text-sm text-accent underline">
        {t('catalog.library')}
      </Link>
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">{t('duplicates.title')}</h1>
        <HelpButton topic="duplicates" label={t('duplicates.title')} />
      </div>
      <p className="text-sm text-muted">{t('duplicates.intro')}</p>
      {query.isPending ? <p className="text-muted">{t('common.loading')}</p> : null}
      <ErrorAlert error={query.error ?? error} />
      {query.data ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="font-medium">
            {total === 0 ? t('duplicates.none') : t('duplicates.count', { count: total })}
          </p>
          {groups.length > 1 ? (
            <Button
              variant="secondary"
              aria-haspopup="dialog"
              disabled={progress !== null}
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t('duplicates.mergeAll')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {progress ? (
        <p role="status" className="text-sm text-muted">
          {t('duplicates.mergeAllProgress', progress)}
        </p>
      ) : null}
      {total > groups.length ? (
        <p className="text-sm text-muted">
          {t('duplicates.moreGroups', { shown: groups.length, total })}
        </p>
      ) : null}
      <div className="flex flex-col gap-4">
        {groups.map((group) => (
          <GroupCard
            key={group.normalizedUrl}
            group={group}
            disabled={progress !== null}
            onMerge={mergeGroup}
          />
        ))}
      </div>

      <Dialog
        open={confirming}
        onClose={closeConfirm}
        title={t('duplicates.mergeAllTitle', { count: groups.length })}
      >
        <p>{t('duplicates.mergeAllText')}</p>
        <div className={DIALOG_ACTIONS}>
          <Button variant="secondary" onClick={closeConfirm}>
            {t('duplicates.cancel')}
          </Button>
          <Button
            onClick={() => {
              void mergeAll();
            }}
          >
            {t('duplicates.mergeAllConfirm')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function GroupCard({
  group,
  disabled,
  onMerge,
}: {
  group: DuplicateGroup;
  disabled: boolean;
  onMerge: (group: DuplicateGroup, keepId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [keepId, setKeepId] = useState(group.suggestedKeepId);
  const [busy, setBusy] = useState(false);
  const url = displayUrl(group.items[0]?.url ?? group.normalizedUrl);
  const headingId = useId();

  return (
    <section
      data-group={group.normalizedUrl}
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="min-w-0 font-semibold break-all">
          {url}
        </h2>
        <span className="text-sm text-muted">
          {t('duplicates.copies', { count: group.items.length })}
        </span>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{t('duplicates.keep')}</legend>
        {group.items.map((item) => (
          <Candidate
            key={item.id}
            bookmark={item}
            name={`keep-${group.normalizedUrl}`}
            checked={keepId === item.id}
            suggested={group.suggestedKeepId === item.id}
            onChoose={() => {
              setKeepId(item.id);
            }}
          />
        ))}
      </fieldset>
      <Button
        className="self-end"
        disabled={disabled || busy}
        aria-label={t('duplicates.mergeLabel', { count: group.items.length, url })}
        onClick={() => {
          setBusy(true);
          void onMerge(group, keepId).finally(() => {
            setBusy(false);
          });
        }}
      >
        {busy ? t('duplicates.merging') : t('duplicates.merge')}
      </Button>
    </section>
  );
}

function Candidate({
  bookmark,
  name,
  checked,
  suggested,
  onChoose,
}: {
  bookmark: Bookmark;
  name: string;
  checked: boolean;
  suggested: boolean;
  onChoose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const title = bookmark.title || hostname(bookmark.url);
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
    new Date(bookmark.createdAt),
  );
  const facts = [
    t('duplicates.savedOn', { date }),
    bookmark.openCount > 0 ? t('duplicates.opened', { count: bookmark.openCount }) : '',
    bookmark.note.trim() === '' ? '' : t('duplicates.hasNote'),
  ].filter((fact) => fact !== '');

  return (
    <label className="flex cursor-pointer gap-3 rounded-lg border border-border p-3 has-checked:border-accent has-checked:bg-accent/5">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChoose}
        aria-label={t('duplicates.keepLabel', { title })}
        className="mt-1 size-4 shrink-0"
      />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium break-words">{title}</span>
          {suggested ? (
            <span className="rounded bg-accent/15 px-1.5 py-0.5 text-xs">
              {t('duplicates.suggested')}
            </span>
          ) : null}
          {bookmark.status === 'catalog' ? (
            <span className="rounded border border-border px-1.5 py-0.5 text-xs text-muted">
              {t('catalog.badge')}
            </span>
          ) : null}
        </span>
        <span className="text-sm break-all text-muted">{bookmark.url}</span>
        <span className="text-xs text-muted">{facts.join(' · ')}</span>
        {bookmark.cockpitPlacements.length > 0 ? (
          <span className="text-xs">
            {t('duplicates.inCockpit', {
              places: bookmark.cockpitPlacements
                .map((place) => `${place.tabName} / ${place.groupName}`)
                .join(', '),
            })}
          </span>
        ) : null}
        {bookmark.collectionPaths.length > 0 || bookmark.tags.length > 0 ? (
          <span className="flex flex-wrap gap-1 text-xs">
            {bookmark.collectionPaths.map((path) => (
              <span key={path} className="rounded border border-border px-1.5 py-0.5">
                {path}
              </span>
            ))}
            {bookmark.tags.map((tag) => (
              <span key={tag} className="rounded bg-bg px-1.5 py-0.5 text-muted">
                #{tag}
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </label>
  );
}
