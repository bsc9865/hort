import type { Bookmark } from '@hort/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { api, ApiRequestError, unwrap } from '../api/client.js';
import { tagKeys } from '../api/tags.js';
import { BookmarkForm } from './BookmarkForm.js';
import { Button } from './Button.js';
import { CollectionPicker } from './CollectionPicker.js';
import { DIALOG_ACTIONS } from './Dialog.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TagInput } from './TagInput.js';
import { setImageColor } from '../api/bookmarks.js';
import { measureImageColor } from '../lib/image-color.js';
import { TextField } from './TextField.js';

type Kind = 'link' | 'note' | 'file';

/** "Add" dialog content: a link, a note or an uploaded file (ADR 0060). */
export function AddItem({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>('link');
  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label={t('add.kindLabel')}
        className="flex gap-1 rounded-lg border border-border p-1"
      >
        {(['link', 'note', 'file'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            className="flex-1 rounded-md px-3 py-1.5 text-sm font-medium hover:bg-bg aria-pressed:bg-accent aria-pressed:text-accent-fg"
            onClick={() => {
              setKind(value);
            }}
          >
            {t(`add.kinds.${value}`)}
          </button>
        ))}
      </div>
      {kind === 'link' ? <BookmarkForm onSaved={onSaved} onCancel={onCancel} /> : null}
      {kind === 'note' ? <NoteForm onSaved={onSaved} onCancel={onCancel} /> : null}
      {kind === 'file' ? <UploadForm onSaved={onSaved} onCancel={onCancel} /> : null}
    </div>
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      queryClient.invalidateQueries({ queryKey: tagKeys.all }),
    ]);
}

function NoteForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const noteId = useId();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [collectionIds, setCollectionIds] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [titleError, setTitleError] = useState<string | undefined>();

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (title.trim() === '') {
      setTitleError(t('validation.required'));
      return;
    }
    setBusy(true);
    setError(null);
    unwrap(api.POST('/notes', { body: { title, note, tags, collectionIds } }))
      .then(async () => {
        await refresh();
        onSaved();
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <ErrorAlert error={error} />
      <TextField
        label={t('bookmarks.title')}
        value={title}
        error={titleError}
        maxLength={500}
        onChange={(event) => {
          setTitle(event.target.value);
          setTitleError(undefined);
        }}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={noteId} className="text-sm font-medium">
          {t('add.noteText')}
        </label>
        <textarea
          id={noteId}
          rows={8}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-3 py-2 text-base"
        />
        <p className="text-sm text-muted">{t('bookmarks.noteHint')}</p>
      </div>
      <TagInput value={tags} onChange={setTags} />
      <CollectionPicker value={collectionIds} onChange={setCollectionIds} />
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('bookmarks.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {t('add.saveNote')}
        </Button>
      </div>
    </form>
  );
}

function UploadForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [collectionIds, setCollectionIds] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [fileError, setFileError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) {
      setFileError(t('add.fileRequired'));
      return;
    }
    const form = new FormData();
    form.set('file', file);
    if (title.trim()) form.set('title', title.trim());
    if (tags.length > 0) form.set('tags', tags.join(','));
    const collectionId = collectionIds[0];
    if (collectionId) form.set('collectionId', collectionId);
    setBusy(true);
    setError(null);
    // Multipart: plain fetch (same origin, session cookie).
    fetch('/api/uploads', { method: 'POST', body: form, credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: { code?: string };
          } | null;
          throw new ApiRequestError(
            (body?.error?.code as ApiRequestError['code'] | undefined) ?? 'INTERNAL',
            res.status,
          );
        }
        // An image's main color is measured here, from the local file (ADR 0072).
        const saved = (await res.json()) as Bookmark;
        if (saved.type === 'image') {
          const color = await measureImageColor(file);
          if (color) await setImageColor(saved.id, color);
        }
        await refresh();
        onSaved();
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <ErrorAlert error={error} />
      <div className="flex flex-col gap-1">
        <label htmlFor={fileId} className="text-sm font-medium">
          {t('add.file')}
        </label>
        <input
          id={fileId}
          type="file"
          aria-invalid={fileError ? true : undefined}
          aria-describedby={`${fileId}-hint`}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setFileError(undefined);
          }}
          className="text-sm"
        />
        <p id={`${fileId}-hint`} className={`text-sm ${fileError ? 'text-danger' : 'text-muted'}`}>
          {fileError ?? t('add.fileHint')}
        </p>
      </div>
      <TextField
        label={t('add.fileTitle')}
        value={title}
        maxLength={500}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
      />
      <TagInput value={tags} onChange={setTags} />
      <CollectionPicker value={collectionIds} onChange={setCollectionIds} />
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('bookmarks.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? t('add.uploading') : t('add.upload')}
        </Button>
      </div>
    </form>
  );
}
