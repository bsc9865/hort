import type { Bookmark } from '@hort/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { bookmarkListQuery } from '../api/bookmarks.js';
import { hostname } from '../lib/url.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';

function Favicon({ bookmark }: { bookmark: Bookmark }) {
  if (bookmark.faviconUrl) {
    return <img src={bookmark.faviconUrl} alt="" className="h-5 w-5 shrink-0" loading="lazy" />;
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-border text-xs font-semibold uppercase"
    >
      {hostname(bookmark.url).charAt(0)}
    </span>
  );
}

function BookmarkItem({ bookmark }: { bookmark: Bookmark }) {
  const { t, i18n } = useTranslation();
  const date = new Date(bookmark.createdAt);
  return (
    <li className="flex gap-3 rounded-lg border border-border bg-surface p-4">
      <Favicon bookmark={bookmark} />
      <div className="min-w-0 flex-1">
        <a
          href={bookmark.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium hover:underline"
        >
          {bookmark.title || hostname(bookmark.url)}
          <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
        </a>
        <p className="truncate text-sm text-muted">
          {hostname(bookmark.url)} ·{' '}
          <time dateTime={bookmark.createdAt}>
            {t('bookmarks.savedOn', {
              date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(date),
            })}
          </time>
        </p>
        {bookmark.description ? (
          <p className="mt-1 line-clamp-2 text-sm">{bookmark.description}</p>
        ) : null}
        {bookmark.metadataState === 'pending' ? (
          <p className="mt-1 text-sm text-muted">{t('bookmarks.metadataPending')}</p>
        ) : null}
      </div>
      {bookmark.previewImageUrl ? (
        <img
          src={bookmark.previewImageUrl}
          alt=""
          loading="lazy"
          className="hidden h-16 w-28 shrink-0 rounded object-cover sm:block"
        />
      ) : null}
    </li>
  );
}

export function BookmarkList({ emptyText }: { emptyText: string }) {
  const { t } = useTranslation();
  const query = useInfiniteQuery(bookmarkListQuery);

  if (query.isPending) return <p className="text-muted">{t('common.loading')}</p>;
  if (query.isError) return <ErrorAlert error={query.error} />;

  const items = query.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted">
        {emptyText}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ul aria-label={t('bookmarks.listLabel')} className="flex flex-col gap-3">
        {items.map((bookmark) => (
          <BookmarkItem key={bookmark.id} bookmark={bookmark} />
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
          {query.isFetchingNextPage ? t('bookmarks.loadingMore') : t('bookmarks.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
