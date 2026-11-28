import type { Bookmark } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { aiStatusQuery } from '../api/ai.js';
import { bookmarkKeys } from '../api/bookmarks.js';
import { api, unwrap } from '../api/client.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';

/**
 * AI summary of an archived page (ADR 0063): shown when there is one; "Summarize" asks the model
 * when summaries are on and the page is archived.
 */
export function SummaryBlock({ bookmark, name }: { bookmark: Bookmark; name: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const status = useQuery(aiStatusQuery).data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!status || status.disabledByServer) return null;
  const canSummarize = status.features.summaries && bookmark.archive?.state === 'done';
  if (!bookmark.summary && !canSummarize) return null;

  const label = busy
    ? t('ai.summarizing')
    : bookmark.summary
      ? t('ai.summarizeAgain')
      : t('ai.summarize');

  const summarize = () => {
    setBusy(true);
    setError(null);
    unwrap(api.POST('/bookmarks/{id}/summary', { params: { path: { id: bookmark.id } } }))
      .then(() => queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }))
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <div className="mt-2 flex flex-col gap-1 text-sm">
      {bookmark.summary ? (
        <details>
          <summary className="cursor-pointer text-muted">
            {t('ai.summaryLabel')}{' '}
            <span className="rounded border border-border px-1 text-xs">{t('ai.aiBadge')}</span>
          </summary>
          <p className="mt-1 rounded-md border border-border p-3">{bookmark.summary.text}</p>
        </details>
      ) : null}
      {canSummarize ? (
        <Button
          variant="ghost"
          className="self-start px-2 py-1 text-xs"
          disabled={busy}
          aria-label={t('ai.actionFor', { action: label, title: name })}
          onClick={summarize}
        >
          {label}
        </Button>
      ) : null}
      <ErrorAlert error={error} />
    </div>
  );
}
