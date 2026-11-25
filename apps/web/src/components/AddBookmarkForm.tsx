import type { BookmarkStatus } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, createBookmark, previewLink } from '../api/bookmarks.js';
import { toHttpUrl } from '../lib/url.js';
import { useDebounced } from '../lib/use-debounced.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';

interface AddBookmarkFormProps {
  onSaved: () => void;
  onCancel: () => void;
}

export function AddBookmarkForm({ onSaved, onCancel }: AddBookmarkFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const noteId = useId();
  const noteHintId = useId();

  const [url, setUrl] = useState('');
  // null = not edited by the user yet: show the value from the preview instead.
  const [titleInput, setTitleInput] = useState<string | null>(null);
  const [descriptionInput, setDescriptionInput] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Extract<BookmarkStatus, 'active' | 'catalog'>>('active');
  const [urlError, setUrlError] = useState<string>();

  const target = toHttpUrl(useDebounced(url, 400));
  const preview = useQuery({
    queryKey: ['link-preview', target],
    queryFn: ({ signal }) => previewLink(target ?? '', signal),
    enabled: target !== null,
    retry: false,
    staleTime: 10 * 60 * 1000,
  });

  const title = titleInput ?? preview.data?.title ?? '';
  const description = descriptionInput ?? preview.data?.description ?? '';

  const save = useMutation({
    mutationFn: createBookmark,
    onSuccess: async () => {
      // Cached previews would still claim the URL is not saved yet.
      queryClient.removeQueries({ queryKey: ['link-preview'] });
      await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
      onSaved();
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const valid = toHttpUrl(url);
    setUrlError(valid ? undefined : t('validation.urlInvalid'));
    if (!valid) return;
    save.mutate({ url: valid, title, description, note, status, source: 'web' });
  }

  const statusText = !target
    ? ''
    : preview.isFetching
      ? t('bookmarks.previewLoading')
      : preview.isError
        ? t('bookmarks.previewFailed')
        : preview.data?.existingBookmarkId
          ? t('bookmarks.alreadySaved')
          : preview.data
            ? t('bookmarks.previewReady')
            : '';

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={save.error} />
      <TextField
        label={t('bookmarks.url')}
        name="url"
        type="url"
        inputMode="url"
        autoComplete="url"
        required
        value={url}
        onChange={(event) => {
          setUrl(event.target.value);
        }}
        hint={t('bookmarks.urlHint')}
        error={urlError}
      />

      <div role="status" className="min-h-5 text-sm text-muted">
        {statusText}
      </div>

      {preview.data && (preview.data.faviconUrl ?? preview.data.previewImageUrl) ? (
        <div className="flex items-center gap-3 rounded-lg border border-border p-3">
          {preview.data.previewImageUrl ? (
            <img
              src={preview.data.previewImageUrl}
              alt=""
              className="h-16 w-28 shrink-0 rounded object-cover"
            />
          ) : null}
          {preview.data.faviconUrl ? (
            <img src={preview.data.faviconUrl} alt="" className="h-6 w-6 shrink-0" />
          ) : null}
          <span className="truncate text-sm text-muted">{preview.data.finalUrl}</span>
        </div>
      ) : null}

      <TextField
        label={t('bookmarks.title')}
        name="title"
        value={title}
        maxLength={500}
        onChange={(event) => {
          setTitleInput(event.target.value);
        }}
      />
      <TextField
        label={t('bookmarks.description')}
        name="description"
        value={description}
        maxLength={2000}
        onChange={(event) => {
          setDescriptionInput(event.target.value);
        }}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={noteId} className="text-sm font-medium">
          {t('bookmarks.note')}
        </label>
        <textarea
          id={noteId}
          name="note"
          rows={3}
          value={note}
          aria-describedby={noteHintId}
          onChange={(event) => {
            setNote(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-3 py-2 text-base"
        />
        <p id={noteHintId} className="text-sm text-muted">
          {t('bookmarks.noteHint')}
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('bookmarks.target')}</legend>
        {(['active', 'catalog'] as const).map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="status"
              value={value}
              checked={status === value}
              onChange={() => {
                setStatus(value);
              }}
            />
            {value === 'active' ? t('bookmarks.targetLibrary') : t('bookmarks.targetCatalog')}
          </label>
        ))}
      </fieldset>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          {t('bookmarks.cancel')}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? t('bookmarks.saving') : t('bookmarks.save')}
        </Button>
      </div>
    </form>
  );
}
