import type { Bookmark, BookmarkListResponse } from '@hort/shared';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiRequestError } from '../api/client.js';
import {
  bookmarkKeys,
  bookmarkListQuery,
  restoreBookmark,
  trashBookmark,
} from '../api/bookmarks.js';
import { hostname } from '../lib/url.js';
import { BookmarkForm } from './BookmarkForm.js';
import { Button } from './Button.js';
import { Dialog } from './Dialog.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

type ListData = InfiniteData<BookmarkListResponse, string | undefined>;

const displayTitle = (bookmark: Bookmark) => bookmark.title || hostname(bookmark.url);

/** Moves focus to the item after (or before) the removed one, or to the page heading. */
function focusNeighbour(items: Bookmark[], removedId: string) {
  const index = items.findIndex((b) => b.id === removedId);
  const neighbour = items[index + 1] ?? items[index - 1];
  requestAnimationFrame(() => {
    const target = neighbour
      ? document.querySelector<HTMLElement>(`[data-bookmark-id="${neighbour.id}"] a`)
      : document.querySelector<HTMLElement>('#main h1');
    if (target && !neighbour) target.tabIndex = -1;
    target?.focus();
  });
}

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

interface BookmarkItemProps {
  bookmark: Bookmark;
  onEdit: (bookmark: Bookmark) => void;
  onTrash: (bookmark: Bookmark) => void;
}

function BookmarkItem({ bookmark, onEdit, onTrash }: BookmarkItemProps) {
  const { t, i18n } = useTranslation();
  const date = new Date(bookmark.createdAt);
  const name = displayTitle(bookmark);
  return (
    <li
      data-bookmark-id={bookmark.id}
      className="flex gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <Favicon bookmark={bookmark} />
      <div className="min-w-0 flex-1">
        <a
          href={bookmark.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium hover:underline"
        >
          {name}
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
        {bookmark.collectionPaths.length > 0 || bookmark.tags.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            {bookmark.collectionPaths.length > 0 ? (
              <ul aria-label={t('bookmarks.collectionsLabel')} className="flex flex-wrap gap-1">
                {bookmark.collectionPaths.map((path) => (
                  <li key={path} className="rounded border border-border px-1.5 py-0.5 text-xs">
                    {path}
                  </li>
                ))}
              </ul>
            ) : null}
            {bookmark.tags.length > 0 ? (
              <ul aria-label={t('bookmarks.tagsLabel')} className="flex flex-wrap gap-1">
                {bookmark.tags.map((tag) => (
                  <li key={tag} className="rounded bg-bg px-1.5 py-0.5 text-xs text-muted">
                    #{tag}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {bookmark.metadataState === 'pending' ? (
          <p className="mt-1 text-sm text-muted">{t('bookmarks.metadataPending')}</p>
        ) : null}
        <div className="mt-2 flex gap-2">
          <Button
            variant="ghost"
            className="px-2 py-1 text-xs"
            aria-label={t('bookmarks.editActionLabel', { title: name })}
            onClick={() => {
              onEdit(bookmark);
            }}
          >
            {t('bookmarks.editAction')}
          </Button>
          <Button
            variant="ghost"
            className="px-2 py-1 text-xs"
            aria-label={t('bookmarks.trashActionLabel', { title: name })}
            onClick={() => {
              onTrash(bookmark);
            }}
          >
            {t('bookmarks.trashAction')}
          </Button>
        </div>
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
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Bookmark | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const closeEdit = useCallback(() => {
    setEditing(null);
  }, []);

  const removeFromList = (id: string) => {
    queryClient.setQueryData<ListData>(bookmarkKeys.list(), (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.filter((b) => b.id !== id),
            })),
          }
        : data,
    );
  };

  const onTrash = (bookmark: Bookmark) => {
    setActionError(null);
    const items = query.data?.pages.flatMap((page) => page.items) ?? [];
    focusNeighbour(items, bookmark.id);
    removeFromList(bookmark.id);
    const previousStatus = bookmark.status === 'catalog' ? 'catalog' : 'active';
    trashBookmark(bookmark.id).then(
      () => {
        toast(t('bookmarks.movedToTrash'), {
          action: {
            label: t('bookmarks.undo'),
            onClick: () => {
              void restoreBookmark(bookmark.id, previousStatus).then(
                async () => {
                  await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
                  toast(t('bookmarks.restored'));
                },
                (error: unknown) => {
                  setActionError(error);
                },
              );
            },
          },
        });
      },
      async (error: unknown) => {
        setActionError(
          error instanceof ApiRequestError ? error : new ApiRequestError('INTERNAL', 0),
        );
        await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
      },
    );
  };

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
      <ErrorAlert error={actionError} />
      <ul aria-label={t('bookmarks.listLabel')} className="flex flex-col gap-3">
        {items.map((bookmark) => (
          <BookmarkItem
            key={bookmark.id}
            bookmark={bookmark}
            onEdit={setEditing}
            onTrash={onTrash}
          />
        ))}
      </ul>
      <Dialog open={editing !== null} onClose={closeEdit} title={t('bookmarks.editTitle')}>
        {editing ? (
          <BookmarkForm
            bookmark={editing}
            onCancel={closeEdit}
            onSaved={() => {
              closeEdit();
              toast(t('bookmarks.updated'));
            }}
          />
        ) : null}
      </Dialog>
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
