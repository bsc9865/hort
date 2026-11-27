import type { Bookmark } from '@hort/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useCallback, useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  addSharedBookmark,
  leaveShared,
  removeSharedBookmark,
  sharedBookmarksQuery,
  sharingKeys,
  updateSharedBookmark,
} from '../../api/sharing.js';
import { Button } from '../../components/Button.js';
import { Dialog, DIALOG_ACTIONS } from '../../components/Dialog.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { TextField } from '../../components/TextField.js';
import { useToast } from '../../components/Toast.js';
import { formString } from '../../lib/form.js';
import { Markdown } from '../../lib/markdown.js';
import { hostname } from '../../lib/url.js';

/** A collection someone shared with you (ADR 0043): read, and with the editor role change it. */
export const Route = createFileRoute('/_app/shared/$collectionId')({ component: SharedPage });

const tagsOf = (value: string) =>
  value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

function SharedPage() {
  const { t } = useTranslation();
  const { collectionId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Bookmark | 'new' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const filterId = useId();
  const query = useInfiniteQuery(sharedBookmarksQuery(collectionId, q.trim()));
  const first = query.data?.pages[0];
  const collection = first?.collection;
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const canEdit = collection?.role === 'editor' || collection?.role === 'admin';

  const refresh = () => queryClient.invalidateQueries({ queryKey: sharingKeys.all });
  const closeEditor = useCallback(() => {
    setEditing(null);
  }, []);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <ErrorAlert error={error ?? query.error} />
      {collection ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 tabIndex={-1} className="text-2xl font-semibold outline-none">
                {collection.name}
              </h1>
              <p className="text-sm text-muted">
                {t('sharedWithMe.by', {
                  owner: collection.ownerEmail,
                  role: t(`members.roles.${collection.role}`),
                })}
              </p>
            </div>
            <div className="flex gap-2">
              {canEdit ? (
                <Button
                  onClick={() => {
                    setEditing('new');
                  }}
                >
                  {t('sharedWithMe.add')}
                </Button>
              ) : null}
              <Button
                variant="secondary"
                onClick={() => {
                  setError(null);
                  leaveShared(collectionId).then(
                    async () => {
                      await refresh();
                      toast(t('sharedWithMe.left', { name: collection.name }));
                      void navigate({ to: '/library' });
                    },
                    (caught: unknown) => {
                      setError(caught);
                    },
                  );
                }}
              >
                {t('sharedWithMe.leave')}
              </Button>
            </div>
          </div>
          <p className="text-sm text-muted">{t('sharedWithMe.ownerHint')}</p>
          <div className="flex flex-col gap-1">
            <label htmlFor={filterId} className="text-sm font-medium">
              {t('sharedWithMe.filter')}
            </label>
            <input
              id={filterId}
              type="search"
              value={q}
              onChange={(event) => {
                setQ(event.target.value);
              }}
              className="rounded-md border border-border bg-surface px-3 py-2 text-base"
            />
          </div>
          {items.length === 0 && !query.isFetching ? (
            <p>{q.trim() ? t('sharedWithMe.noMatch') : t('sharedWithMe.empty')}</p>
          ) : null}
          <ul
            aria-label={t('sharedWithMe.listLabel', { name: collection.name })}
            className="flex flex-col gap-2"
          >
            {items.map((bookmark) => (
              <li
                key={bookmark.id}
                className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3"
              >
                <a
                  href={bookmark.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium hover:underline"
                >
                  {bookmark.title || bookmark.url}
                  <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
                </a>
                <span className="text-xs text-muted">{hostname(bookmark.url)}</span>
                {bookmark.description ? <p className="text-sm">{bookmark.description}</p> : null}
                {bookmark.note ? (
                  <Markdown text={bookmark.note} className="text-sm text-muted" />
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
                {canEdit ? (
                  <div className="flex gap-3 text-sm">
                    <button
                      type="button"
                      className="underline"
                      aria-label={t('sharedWithMe.editLabel', {
                        title: bookmark.title || bookmark.url,
                      })}
                      onClick={() => {
                        setEditing(bookmark);
                      }}
                    >
                      {t('sharedWithMe.edit')}
                    </button>
                    <button
                      type="button"
                      className="underline"
                      aria-label={t('sharedWithMe.removeLabel', {
                        title: bookmark.title || bookmark.url,
                      })}
                      onClick={() => {
                        setError(null);
                        removeSharedBookmark(collectionId, bookmark.id).then(
                          async () => {
                            await refresh();
                            toast(
                              t('sharedWithMe.removed', { title: bookmark.title || bookmark.url }),
                            );
                          },
                          (caught: unknown) => {
                            setError(caught);
                          },
                        );
                      }}
                    >
                      {t('sharedWithMe.remove')}
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {query.hasNextPage ? (
            <Button
              variant="secondary"
              className="self-start"
              disabled={query.isFetchingNextPage}
              onClick={() => {
                void query.fetchNextPage();
              }}
            >
              {t('sharedWithMe.more')}
            </Button>
          ) : null}
        </>
      ) : query.isPending ? (
        <p className="text-muted">{t('sharedWithMe.loading')}</p>
      ) : null}

      <Dialog
        open={editing !== null}
        onClose={closeEditor}
        title={editing === 'new' ? t('sharedWithMe.add') : t('sharedWithMe.editTitle')}
      >
        {editing ? (
          <SharedBookmarkForm
            collectionId={collectionId}
            bookmark={editing === 'new' ? undefined : editing}
            onDone={async (message) => {
              setEditing(null);
              await refresh();
              if (message) toast(message);
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function SharedBookmarkForm({
  collectionId,
  bookmark,
  onDone,
}: {
  collectionId: string;
  bookmark: Bookmark | undefined;
  onDone: (message: string | null) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [urlError, setUrlError] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const url = formString(data, 'url').trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      setUrlError(t('sharedWithMe.urlInvalid'));
      return;
    }
    setUrlError(undefined);
    const body = {
      url,
      title: formString(data, 'title').trim(),
      note: formString(data, 'note'),
      tags: tagsOf(formString(data, 'tags')),
    };
    setBusy(true);
    setError(null);
    const request = bookmark
      ? updateSharedBookmark(collectionId, bookmark.id, body)
      : addSharedBookmark(collectionId, body);
    request.then(
      async () => {
        await onDone(bookmark ? t('sharedWithMe.saved') : t('sharedWithMe.added'));
      },
      (caught: unknown) => {
        setBusy(false);
        setError(caught);
      },
    );
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={error} />
      <TextField
        label={t('sharedWithMe.url')}
        name="url"
        type="url"
        defaultValue={bookmark?.url ?? ''}
        required
        error={urlError}
      />
      <TextField
        label={t('sharedWithMe.titleField')}
        name="title"
        defaultValue={bookmark?.title ?? ''}
      />
      <TextField
        label={t('sharedWithMe.tags')}
        hint={t('sharedWithMe.tagsHint')}
        name="tags"
        defaultValue={bookmark?.tags.join(', ') ?? ''}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor="shared-note" className="text-sm font-medium">
          {t('sharedWithMe.note')}
        </label>
        <textarea
          id="shared-note"
          name="note"
          rows={4}
          defaultValue={bookmark?.note ?? ''}
          className="rounded-md border border-border bg-surface px-3 py-2 text-base"
        />
      </div>
      <div className={DIALOG_ACTIONS}>
        <Button
          variant="secondary"
          onClick={() => {
            void onDone(null);
          }}
        >
          {t('sharedWithMe.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {t('sharedWithMe.save')}
        </Button>
      </div>
    </form>
  );
}
