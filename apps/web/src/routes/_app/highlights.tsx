import { HIGHLIGHT_COLORS, type HighlightColor } from '@hort/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { allHighlightsQuery } from '../../api/highlights.js';
import { Button } from '../../components/Button.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { Markdown } from '../../lib/markdown.js';
import { reviewQueueQuery } from '../../api/review.js';
import { useDebounced } from '../../lib/use-debounced.js';
import { HelpButton } from '../../help/HelpButton.js';

/** All highlights across the library, newest first (ADR 0035). */
export const Route = createFileRoute('/_app/highlights')({ component: HighlightsPage });

function HighlightsPage() {
  const { t, i18n } = useTranslation();
  const reviewDue = useQuery(reviewQueueQuery).data?.dueCount ?? 0;
  const searchId = useId();
  const colorId = useId();
  const [text, setText] = useState('');
  const [color, setColor] = useState<HighlightColor | ''>('');
  const q = useDebounced(text.trim(), 200);
  const query = useInfiniteQuery(allHighlightsQuery(q, color));
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const filtering = q !== '' || color !== '';
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(value));

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">{t('highlights.title')}</h1>
          <HelpButton topic="highlights" label={t('highlights.title')} />
        </div>
        <Link
          to="/review"
          className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-bg"
        >
          {t('review.start', { count: reviewDue })}
        </Link>
      </div>
      <p className="text-sm text-muted">{t('highlights.intro')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={searchId} className="text-sm font-medium">
            {t('highlights.search')}
          </label>
          <input
            id={searchId}
            type="search"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
            className="w-64 rounded-md border border-border bg-surface px-3 py-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={colorId} className="text-sm font-medium">
            {t('highlights.color')}
          </label>
          <select
            id={colorId}
            value={color}
            onChange={(event) => {
              setColor(event.target.value as HighlightColor | '');
            }}
            className="rounded-md border border-border bg-surface px-2 py-2 text-sm"
          >
            <option value="">{t('highlights.allColors')}</option>
            {HIGHLIGHT_COLORS.map((value) => (
              <option key={value} value={value}>
                {t(`highlights.colors.${value}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ErrorAlert error={query.error} />
      {query.isPending ? <p className="text-muted">{t('common.loading')}</p> : null}
      {query.data && items.length === 0 ? (
        <p
          role="status"
          className="rounded-xl border border-dashed border-border p-8 text-center text-muted"
        >
          {filtering ? t('highlights.noMatches') : t('highlights.empty')}
        </p>
      ) : null}
      <ul aria-label={t('highlights.title')} className="flex flex-col gap-4">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
          >
            <blockquote className={`hl-${item.color} rounded px-3 py-2`}>{item.text}</blockquote>
            {item.note.trim() !== '' ? <Markdown text={item.note} className="text-sm" /> : null}
            <p className="flex flex-wrap gap-x-2 text-sm text-muted">
              <Link
                to="/read/$bookmarkId"
                params={{ bookmarkId: item.bookmarkId }}
                className="font-medium text-accent underline"
              >
                {item.bookmark.title}
              </Link>
              <span>·</span>
              <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
            </p>
          </li>
        ))}
      </ul>
      {query.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-center"
          disabled={query.isFetchingNextPage}
          onClick={() => {
            void query.fetchNextPage();
          }}
        >
          {t('highlights.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
