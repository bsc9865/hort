import { REVIEW_GRADES, type HighlightWithBookmark, type ReviewGrade } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gradeReview, reviewKeys, reviewQueueQuery } from '../../api/review.js';
import { Button } from '../../components/Button.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { Markdown } from '../../lib/markdown.js';
import { HelpButton } from '../../help/HelpButton.js';

/** Spaced repetition of highlights (ADR 0058): one card at a time, keys 1–4 grade it. */
export const Route = createFileRoute('/_app/review')({ component: ReviewPage });

function ReviewPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queue = useQuery({ ...reviewQueueQuery, refetchOnWindowFocus: false });
  // The session is the queue as loaded; graded cards leave it.
  const [session, setSession] = useState<HighlightWithBookmark[] | null>(null);
  const [done, setDone] = useState(0);
  const [showNote, setShowNote] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const cards = session ?? queue.data?.items ?? [];
  const card = cards[0];

  const grade = (value: ReviewGrade) => {
    if (!card || busy) return;
    setBusy(true);
    setError(null);
    gradeReview(card.id, value)
      .then(() => {
        setSession(cards.slice(1));
        setDone((n) => n + 1);
        setShowNote(false);
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      const index = ['1', '2', '3', '4'].indexOf(event.key);
      const value = REVIEW_GRADES[index];
      if (value) {
        event.preventDefault();
        grade(value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  });

  const finished = queue.data !== undefined && !card;
  useEffect(() => {
    if (finished && done > 0) void queryClient.invalidateQueries({ queryKey: reviewKeys.all });
  }, [finished, done, queryClient]);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">{t('review.title')}</h1>
          <HelpButton topic="review" label={t('review.title')} />
        </div>
        <p className="text-sm text-muted">{t('review.intro')}</p>
      </div>
      <ErrorAlert error={queue.error ?? error} />
      {card ? (
        <section
          aria-labelledby="review-card"
          className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
        >
          <p className="text-sm text-muted" role="status">
            {t('review.progress', { done, total: done + cards.length })}
          </p>
          <h2 id="review-card" className="sr-only">
            {t('review.cardLabel')}
          </h2>
          <blockquote className="border-l-4 border-accent pl-4 font-serif text-lg">
            {card.text}
          </blockquote>
          <p className="text-sm">
            <Link
              to="/read/$bookmarkId"
              params={{ bookmarkId: card.bookmark.id }}
              className="underline"
            >
              {card.bookmark.title}
            </Link>
          </p>
          {card.note.trim() !== '' ? (
            showNote ? (
              <Markdown text={card.note} className="rounded-md border border-border p-3 text-sm" />
            ) : (
              <Button
                variant="ghost"
                className="self-start px-3 py-1.5"
                onClick={() => {
                  setShowNote(true);
                }}
              >
                {t('review.showNote')}
              </Button>
            )
          ) : null}
          <div role="group" aria-label={t('review.gradeLabel')} className="flex flex-wrap gap-2">
            {REVIEW_GRADES.map((value, index) => (
              <Button
                key={value}
                variant={value === 'good' ? 'primary' : 'secondary'}
                disabled={busy}
                aria-keyshortcuts={String(index + 1)}
                onClick={() => {
                  grade(value);
                }}
              >
                {t(`review.grades.${value}`)}
                <kbd className="ml-2 text-xs text-muted" aria-hidden="true">
                  {index + 1}
                </kbd>
              </Button>
            ))}
          </div>
        </section>
      ) : finished ? (
        <p className="rounded-xl border border-border bg-surface p-6 text-sm" role="status">
          {done > 0 ? t('review.finished', { count: done }) : t('review.nothingDue')}{' '}
          <Link to="/highlights" className="underline">
            {t('review.toHighlights')}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
