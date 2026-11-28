import { tagKey, type Bookmark } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { aiStatusQuery, decideTagSuggestions, suggestTags } from '../api/ai.js';
import { bookmarkKeys } from '../api/bookmarks.js';
import { tagKeys } from '../api/tags.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';

const chip = 'flex items-center rounded border border-dashed border-border text-xs';
const chipButton =
  'inline-flex min-h-6 min-w-6 items-center justify-center px-1.5 py-0.5 hover:bg-bg hover:underline focus-visible:outline-2 focus-visible:outline-accent';

/**
 * Tags the AI suggested for a bookmark in the list (ADR 0048): accept one, all, or reject one.
 * Nothing changes until the person decides. Hidden when AI is disabled on the server.
 */
export function SuggestedTags({ bookmark }: { bookmark: Bookmark }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const status = useQuery(aiStatusQuery);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  if (bookmark.suggestedTags.length === 0 || status.data?.disabledByServer !== false) return null;

  const decide = (body: { accept?: string[]; reject?: string[] }) => {
    setBusy(true);
    setError(null);
    decideTagSuggestions(bookmark.id, body)
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
        if (body.accept) await queryClient.invalidateQueries({ queryKey: tagKeys.all });
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <div className="mt-2 flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-muted">{t('ai.suggestedTags')}</span>
        <ul aria-label={t('ai.suggestedTagsLabel')} className="flex flex-wrap gap-1">
          {bookmark.suggestedTags.map((tag) => (
            <li key={tag} className={chip}>
              <button
                type="button"
                className={chipButton}
                disabled={busy}
                aria-label={t('ai.acceptTag', { tag })}
                onClick={() => {
                  decide({ accept: [tag] });
                }}
              >
                +#{tag}
              </button>
              <button
                type="button"
                className={`${chipButton} border-l border-dashed border-border text-muted`}
                disabled={busy}
                aria-label={t('ai.rejectTag', { tag })}
                onClick={() => {
                  decide({ reject: [tag] });
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
        {bookmark.suggestedTags.length > 1 ? (
          <button
            type="button"
            className="min-h-6 px-1 text-xs text-accent hover:underline"
            disabled={busy}
            onClick={() => {
              decide({ accept: bookmark.suggestedTags });
            }}
          >
            {t('ai.acceptAll')}
          </button>
        ) : null}
      </div>
      <ErrorAlert error={error} />
    </div>
  );
}

/**
 * In the edit form: suggested tags to add with one click, and "suggest tags" to ask the model
 * now. Adding only changes the form; saving the bookmark settles the suggestion.
 */
export function FormTagSuggestions({
  bookmark,
  tags,
  onAdd,
}: {
  bookmark: Bookmark;
  tags: string[];
  onAdd: (tag: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const enabled = useQuery(aiStatusQuery).data?.features.tagSuggestions ?? false;
  const [suggested, setSuggested] = useState(bookmark.suggestedTags);
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!enabled) return null;
  const have = new Set(tags.map(tagKey));
  const open = suggested.filter((tag) => !have.has(tagKey(tag)));

  const ask = () => {
    setAsking(true);
    setError(null);
    suggestTags(bookmark.id)
      .then(async (updated) => {
        setSuggested(updated.suggestedTags);
        setAsked(true);
        await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setAsking(false);
      });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {open.length > 0 ? (
          <ul aria-label={t('ai.suggestedTagsLabel')} className="flex flex-wrap gap-1">
            {open.map((tag) => (
              <li key={tag} className={chip}>
                <button
                  type="button"
                  className={chipButton}
                  aria-label={t('ai.addSuggestedTag', { tag })}
                  onClick={() => {
                    onAdd(tag);
                  }}
                >
                  +#{tag}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <Button variant="secondary" onClick={ask} disabled={asking}>
          {asking ? t('ai.suggesting') : t('ai.suggestTags')}
        </Button>
      </div>
      {asked && !asking && open.length === 0 && error === null ? (
        <p role="status" className="text-xs text-muted">
          {t('ai.noSuggestions')}
        </p>
      ) : null}
      <ErrorAlert error={error} />
    </div>
  );
}
