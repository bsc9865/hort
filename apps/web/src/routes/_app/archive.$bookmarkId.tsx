import type { Snapshot, SnapshotKind } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  archiveKeys,
  archiveNow,
  archiveSummaryQuery,
  formatBytes,
  snapshotsQuery,
} from '../../api/archive.js';
import { bookmarkKeys, bookmarkQuery } from '../../api/bookmarks.js';
import { Button } from '../../components/Button.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { useToast } from '../../components/Toast.js';
import { hostname } from '../../lib/url.js';

/** The archive of one bookmark: reader view, archived page, screenshot, PDF (ADR 0032). */
export const Route = createFileRoute('/_app/archive/$bookmarkId')({ component: ArchivePage });

type View = 'readable' | 'html' | 'screenshot';

function ArchivePage() {
  const { t, i18n } = useTranslation();
  const { bookmarkId } = Route.useParams();
  const queryClient = useQueryClient();
  const toast = useToast();
  const bookmark = useQuery(bookmarkQuery(bookmarkId));
  const archive = useQuery(snapshotsQuery(bookmarkId));
  const available = useQuery(archiveSummaryQuery).data?.available;
  const [chosen, setChosen] = useState<View | null>(null);
  const start = useMutation({
    mutationFn: () => archiveNow(bookmarkId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: archiveKeys.all }),
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      ]);
      toast(t('archive.queued'));
    },
  });

  const title = bookmark.data
    ? bookmark.data.title || hostname(bookmark.data.url)
    : t('archive.title');
  const data = archive.data;
  const items = data?.items ?? [];
  const byKind = (kind: SnapshotKind): Snapshot | undefined =>
    items.find((item) => item.kind === kind);
  const views = (['readable', 'html', 'screenshot'] as const).filter((kind) => byKind(kind));
  const view = chosen && views.includes(chosen) ? chosen : views[0];
  const current = view ? byKind(view) : undefined;
  const pdf = byKind('pdf');
  const state = data?.archive?.state;
  const viewLabel = {
    readable: t('archive.readable'),
    html: t('archive.snapshot'),
    screenshot: t('archive.screenshot'),
  };

  return (
    <div className="flex flex-col gap-4">
      <Link to="/library" className="self-start text-sm text-accent underline">
        {t('archive.back')}
      </Link>
      <h1 className="text-2xl font-semibold break-words">{t('archive.pageTitle', { title })}</h1>
      <ErrorAlert error={bookmark.error ?? archive.error ?? start.error} />
      {bookmark.data ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
          <a
            href={bookmark.data.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent underline"
          >
            {t('archive.original')}
          </a>
          {data?.archive?.archivedAt ? (
            <span>
              {t('archive.archivedOn', {
                date: new Intl.DateTimeFormat(i18n.language, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(data.archive.archivedAt)),
                size: formatBytes(data.archive.size, i18n.language),
              })}
            </span>
          ) : null}
          {data?.finalUrl && data.finalUrl !== bookmark.data.url ? (
            <span className="break-all">{t('archive.capturedFrom', { url: data.finalUrl })}</span>
          ) : null}
          {available ? (
            <Button
              variant="secondary"
              className="px-3 py-1.5"
              disabled={start.isPending || state === 'pending'}
              onClick={() => {
                start.mutate();
              }}
            >
              {items.length > 0 ? t('archive.rearchive') : t('archive.archiveNow')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {available === false ? (
        <p className="text-sm text-muted">{t('archive.unavailable')}</p>
      ) : null}

      {data ? (
        <p role="status" className="text-sm">
          {state === 'pending'
            ? t('archive.pending')
            : (state === 'failed' || state === 'skipped') && data.archive?.reason
              ? `${state === 'failed' ? t('archive.badgeFailed') : t('archive.badgeSkipped')}: ${t(`archive.reasons.${data.archive.reason}`)}${data.archive.httpStatus && state === 'failed' ? ` (HTTP ${String(data.archive.httpStatus)})` : ''}`
              : items.length === 0
                ? t('archive.none')
                : ''}
        </p>
      ) : null}

      {views.length > 0 && view && current ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={t('archive.viewsLabel')}
              className="inline-flex gap-1 rounded-lg border border-border bg-surface p-1"
            >
              {views.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={kind === view}
                  onClick={() => {
                    setChosen(kind);
                  }}
                  className="rounded-md px-3 py-1 text-sm font-medium hover:bg-bg aria-pressed:bg-accent aria-pressed:text-accent-fg"
                >
                  {viewLabel[kind]}
                </button>
              ))}
            </div>
            <a
              href={current.url}
              target="_blank"
              rel="noopener"
              className="text-sm text-accent underline"
            >
              {t('archive.openNewTab')}
            </a>
            {pdf ? (
              <a
                href={pdf.url}
                target="_blank"
                rel="noopener"
                className="text-sm text-accent underline"
              >
                {t('archive.openPdf')}
              </a>
            ) : null}
          </div>
          {byKind('readable') ? (
            <Link
              to="/read/$bookmarkId"
              params={{ bookmarkId }}
              className="self-start rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg"
            >
              {t('archive.openReader')}
            </Link>
          ) : null}
          {!byKind('readable') ? (
            <p className="text-sm text-muted">{t('archive.noReadable')}</p>
          ) : null}
          {view === 'screenshot' ? (
            <img
              src={current.url}
              alt={t('archive.screenshotAlt', { title })}
              className="w-full max-w-5xl rounded-lg border border-border"
            />
          ) : (
            <iframe
              key={current.id}
              src={current.url}
              title={t('archive.frameTitle', { title })}
              // Same rules as the server's CSP: no scripts, opaque origin.
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              className="h-[75vh] w-full rounded-lg border border-border bg-white"
            />
          )}
        </>
      ) : null}
    </div>
  );
}
