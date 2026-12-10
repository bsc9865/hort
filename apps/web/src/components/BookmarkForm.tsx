import type { Bookmark, BookmarkStatus, UpdateBookmarkRequest } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, createBookmark, previewLink, updateBookmark } from '../api/bookmarks.js';
import { collectionKeys } from '../api/collections.js';
import { dashboardApi, dashboardKeys, dashboardQuery } from '../api/dashboard.js';
import { rediscoverKeys } from '../api/rediscover.js';
import { tagKeys } from '../api/tags.js';
import { focusField } from '../lib/form.js';
import { Markdown } from '../lib/markdown.js';
import { toHttpUrl } from '../lib/url.js';
import { useDebounced } from '../lib/use-debounced.js';
import { Button } from './Button.js';
import { CollectionPicker } from './CollectionPicker.js';
import { ErrorAlert } from './ErrorAlert.js';
import { FormTagSuggestions } from './TagSuggestions.js';
import { TagInput } from './TagInput.js';
import { TextField } from './TextField.js';
import { fromDateInput, toDateInput } from '../lib/reminder.js';
import { DIALOG_ACTIONS } from './Dialog.js';
import { useToast } from './Toast.js';
import { api, unwrap } from '../api/client.js';
import { ChevronDownIcon } from './icons.js';

const MORE_KEY = 'hort.bookmarkFormMore';

function readMoreOptions(): boolean {
  try {
    return localStorage.getItem(MORE_KEY) === 'open';
  } catch {
    // Storage may be blocked: start folded.
    return false;
  }
}

function writeMoreOptions(open: boolean): void {
  try {
    localStorage.setItem(MORE_KEY, open ? 'open' : 'closed');
  } catch {
    // Not remembered when storage is blocked; the choice still applies to this dialog.
  }
}

type EditableStatus = Extract<BookmarkStatus, 'active' | 'catalog'>;

interface BookmarkFormProps {
  /** Edit this bookmark; omitted: create a new one. */
  bookmark?: Bookmark;
  /** Prefill for a new bookmark (bookmarklet, share target). */
  initial?: { url?: string | undefined; title?: string | undefined };
  onSaved: () => void;
  onCancel: () => void;
}

interface FormValues {
  url: string;
  title: string;
  description: string;
  note: string;
  status: EditableStatus;
  tags: string[];
  collectionIds: string[];
  /** Reminder as `<input type="date">` value ('' = none, ADR 0051). */
  remind: string;
  /** Watch the page for changes (ADR 0055). */
  watch: boolean;
  /** Also place the new bookmark in this cockpit group ('' = no). */
  groupId: string;
}

/** Only the fields that differ from the stored bookmark. */
function changedFields(bookmark: Bookmark, values: FormValues): UpdateBookmarkRequest {
  const changes: UpdateBookmarkRequest = {};
  if (values.url !== bookmark.url) changes.url = values.url;
  if (values.title !== bookmark.title) changes.title = values.title;
  if (values.description !== bookmark.description) changes.description = values.description;
  if (values.note !== bookmark.note) changes.note = values.note;
  if (values.status !== bookmark.status) changes.status = values.status;
  if (values.tags.join('\n') !== bookmark.tags.join('\n')) changes.tags = values.tags;
  if (values.watch !== (bookmark.watch !== null)) changes.watchChanges = values.watch;
  if (values.remind !== toDateInput(bookmark.remindAt)) {
    changes.remindAt = fromDateInput(values.remind);
  }
  const before = bookmark.collections.map((c) => c.id);
  if (
    values.collectionIds.length !== before.length ||
    values.collectionIds.some((id) => !before.includes(id))
  ) {
    changes.collectionIds = values.collectionIds;
  }
  return changes;
}

export function BookmarkForm({ bookmark, initial, onSaved, onCancel }: BookmarkFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const noteId = useId();
  const noteHintId = useId();
  const groupSelectId = useId();
  const groupHintId = useId();
  const editing = bookmark !== undefined;

  const [url, setUrl] = useState(bookmark?.url ?? initial?.url ?? '');
  // null = not edited yet: show the value from the preview instead (create mode only).
  const [titleInput, setTitleInput] = useState<string | null>(
    // An empty prefilled title falls back to the preview's title.
    bookmark?.title ?? (initial?.title === '' ? null : (initial?.title ?? null)),
  );
  const [descriptionInput, setDescriptionInput] = useState<string | null>(
    bookmark?.description ?? null,
  );
  const [note, setNote] = useState(bookmark?.note ?? '');
  const [remind, setRemind] = useState(toDateInput(bookmark?.remindAt ?? null));
  const [watch, setWatch] = useState(bookmark ? bookmark.watch !== null : false);
  const remindId = useId();
  const [tags, setTags] = useState<string[]>(bookmark?.tags ?? []);
  const [collectionIds, setCollectionIds] = useState<string[]>(
    bookmark?.collections.map((c) => c.id) ?? [],
  );
  const [status, setStatus] = useState<EditableStatus>(
    bookmark?.status === 'catalog' ? 'catalog' : 'active',
  );
  const [urlError, setUrlError] = useState<string>();
  // Fields most people never need wait behind "More options" (ADR 0091); the choice is
  // remembered, and a bookmark that uses them opens with them shown.
  const moreId = useId();
  const filled = [
    descriptionInput !== null && descriptionInput.trim() !== '',
    note.trim() !== '',
    remind !== '',
    watch,
    status === 'catalog',
  ].filter(Boolean).length;
  const [more, setMore] = useState(() => readMoreOptions() || (editing && filled > 0));
  const showMore = (open: boolean) => {
    setMore(open);
    writeMoreOptions(open);
  };
  const isLink = !bookmark || bookmark.type === 'link';
  const [groupId, setGroupId] = useState('');
  const toast = useToast();
  // Placing a new link in the cockpit is offered when creating only.
  const dashboard = useQuery({ ...dashboardQuery, enabled: !editing });
  const cockpitTabs = (dashboard.data?.tabs ?? []).filter((tab) => tab.groups.length > 0);

  const debounced = toHttpUrl(useDebounced(url, 400));
  // When editing, only preview a changed address.
  const target = editing && debounced === bookmark.url ? null : debounced;
  const preview = useQuery({
    queryKey: ['link-preview', target],
    queryFn: ({ signal }) => previewLink(target ?? '', signal),
    enabled: target !== null,
    retry: false,
    staleTime: 10 * 60 * 1000,
  });

  const title = titleInput ?? preview.data?.title ?? '';
  const description = descriptionInput ?? preview.data?.description ?? '';
  const alreadySaved =
    preview.data?.existingBookmarkId != null && preview.data.existingBookmarkId !== bookmark?.id;

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      if (!bookmark) {
        const { groupId: group, remind, watch, ...fields } = values;
        const remindAt = fromDateInput(remind);
        const created = await createBookmark({
          ...fields,
          source: 'web',
          ...(remindAt ? { remindAt } : {}),
          ...(watch ? { watchChanges: true } : {}),
        });
        if (group) await dashboardApi.createItem({ groupId: group, bookmarkId: created.id });
        return;
      }
      const changes = changedFields(bookmark, values);
      if (Object.keys(changes).length > 0) await updateBookmark(bookmark.id, changes);
    },
    onSuccess: async () => {
      // Cached previews would still claim the URL is not saved yet.
      queryClient.removeQueries({ queryKey: ['link-preview'] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
        queryClient.invalidateQueries({ queryKey: tagKeys.all }),
        queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        // The cockpit greeting counts this week's saves.
        queryClient.invalidateQueries({ queryKey: rediscoverKeys.all }),
      ]);
      onSaved();
    },
  });

  // Completes the already saved bookmark with what was entered here (tags and collections are
  // added, a cockpit group places it) and brings it back from the trash if it was there.
  const merge = useMutation({
    mutationFn: async (existingId: string) => {
      const existing = await unwrap(
        api.GET('/bookmarks/{id}', { params: { path: { id: existingId } } }),
      );
      await updateBookmark(existingId, {
        tags: [...new Set([...existing.tags, ...tags])],
        collectionIds: [
          ...new Set([
            ...existing.collections.map((collection) => collection.id),
            ...collectionIds,
          ]),
        ],
        ...(existing.status === 'trashed' || groupId ? { status: 'active' as const } : {}),
        ...(note !== '' && existing.note === '' ? { note } : {}),
      });
      if (groupId) {
        await dashboardApi.createItem({ groupId, bookmarkId: existingId }).catch(() => undefined);
      }
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['link-preview'] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
        queryClient.invalidateQueries({ queryKey: tagKeys.all }),
        queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]);
      onSaved();
      // After the caller's own "saved" message, which it replaces.
      toast(t('bookmarks.existingUpdated'));
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // Notes and uploads keep their internal address (ADR 0060).
    const valid = isLink ? toHttpUrl(url) : url;
    setUrlError(valid ? undefined : t('validation.urlInvalid'));
    if (!valid) {
      // The field may be scrolled out of a long dialog: bring it (and its message) into view.
      focusField(event.currentTarget, 'url');
      return;
    }
    save.mutate({
      url: valid,
      title,
      description,
      note,
      // Cockpit links are always active (the server activates them as well).
      status: groupId ? 'active' : status,
      tags,
      collectionIds,
      remind,
      watch,
      groupId,
    });
  }

  const statusText = !target
    ? ''
    : preview.isFetching
      ? t('bookmarks.previewLoading')
      : preview.isError
        ? t('bookmarks.previewFailed')
        : alreadySaved
          ? preview.data?.existingInTrash
            ? t('bookmarks.alreadySavedTrashed')
            : t('bookmarks.alreadySaved')
          : preview.data
            ? editing
              ? t('bookmarks.urlChangedHint')
              : t('bookmarks.previewReady')
            : '';

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={save.error ?? merge.error} />
      {isLink ? (
        <>
          <TextField
            label={t('bookmarks.url')}
            name="url"
            // The dialog starts here, before the link/note/file switch (ADR 0060).
            data-autofocus=""
            type="url"
            inputMode="url"
            autoComplete="url"
            required
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setUrlError(undefined);
            }}
            hint={editing ? undefined : t('bookmarks.urlHint')}
            error={urlError}
          />
          {/* No reserved gap: it collapses while there is nothing to say. */}
          <div role="status" className="text-sm text-muted empty:-mt-4">
            {statusText}
          </div>
          {alreadySaved && !editing && preview.data?.existingBookmarkId ? (
            // Saving would make a second bookmark: offer to complete (or restore) the saved one
            // instead – what the browser extension does.
            <div className="-mt-2 flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                disabled={merge.isPending}
                onClick={() => {
                  const existingId = preview.data.existingBookmarkId;
                  if (existingId) merge.mutate(existingId);
                }}
              >
                {preview.data.existingInTrash
                  ? t('bookmarks.restoreExisting')
                  : t('bookmarks.updateExisting')}
              </Button>
              <span className="text-xs text-muted">{t('bookmarks.saveAgainHint')}</span>
            </div>
          ) : null}
        </>
      ) : null}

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
      <TagInput value={tags} onChange={setTags} />
      {bookmark ? (
        <FormTagSuggestions
          bookmark={bookmark}
          tags={tags}
          onAdd={(tag) => {
            setTags((current) => [...current, tag]);
          }}
        />
      ) : null}
      <CollectionPicker value={collectionIds} onChange={setCollectionIds} />

      {!editing && cockpitTabs.length > 0 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={groupSelectId} className="text-sm font-medium">
            {t('bookmarks.cockpitGroup')}
          </label>
          <select
            id={groupSelectId}
            value={groupId}
            aria-describedby={groupHintId}
            onChange={(event) => {
              setGroupId(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-2 text-sm"
          >
            <option value="">{t('bookmarks.cockpitGroupNone')}</option>
            {cockpitTabs.map((tab) => (
              <optgroup key={tab.id} label={tab.name}>
                {tab.groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p id={groupHintId} className="text-sm text-muted">
            {t('bookmarks.cockpitGroupHint')}
          </p>
        </div>
      ) : null}

      {more ? (
        <div id={moreId} className="flex flex-col gap-4">
          <TextField
            label={t('bookmarks.description')}
            name="description"
            value={description}
            maxLength={2000}
            onChange={(event) => {
              setDescriptionInput(event.target.value);
            }}
          />
          {isLink ? (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={watch}
                onChange={(event) => {
                  setWatch(event.target.checked);
                }}
              />
              <span>
                {t('watch.watchLabel')}
                <span className="block text-xs text-muted">{t('watch.watchHint')}</span>
              </span>
            </label>
          ) : null}
          <div className="flex flex-col gap-1">
            <label htmlFor={remindId} className="text-sm font-medium">
              {t('rediscover.remindOn')}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={remindId}
                type="date"
                value={remind}
                onChange={(event) => {
                  setRemind(event.target.value);
                }}
                className="rounded-md border border-border bg-surface px-3 py-2 text-base"
              />
              {remind !== '' ? (
                <Button
                  variant="ghost"
                  className="px-3 py-1.5"
                  onClick={() => {
                    setRemind('');
                  }}
                >
                  {t('rediscover.removeReminder')}
                </Button>
              ) : null}
            </div>
          </div>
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
            {note.trim() !== '' ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">
                  {t('bookmarks.notePreview')}
                </summary>
                <Markdown text={note} className="mt-2 rounded-md border border-border p-3" />
              </details>
            ) : null}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('bookmarks.target')}</legend>
            {(['active', 'catalog'] as const).map((value) => (
              <label key={value} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="status"
                  value={value}
                  checked={(groupId ? 'active' : status) === value}
                  disabled={value === 'catalog' && groupId !== ''}
                  onChange={() => {
                    setStatus(value);
                  }}
                />
                {value === 'active' ? t('bookmarks.targetLibrary') : t('bookmarks.targetCatalog')}
              </label>
            ))}
          </fieldset>
        </div>
      ) : null}

      <div className={`${DIALOG_ACTIONS} flex-wrap`}>
        {/* In the bar, so it never hides behind it (a long form scrolled it out of sight). */}
        <Button
          variant="ghost"
          // Phones: a row of its own, so Cancel and Save stay together.
          className="mr-auto basis-full justify-start px-2 sm:basis-auto"
          aria-expanded={more}
          aria-controls={more ? moreId : undefined}
          onClick={() => {
            const open = !more;
            showMore(open);
            if (open) {
              // The fields appear above the bar: bring them into view.
              requestAnimationFrame(() => {
                // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- jsdom (tests) has no scrollIntoView
                document.getElementById(moreId)?.scrollIntoView?.({ block: 'nearest' });
              });
            }
          }}
        >
          <ChevronDownIcon className={`size-4 transition-transform ${more ? '' : '-rotate-90'}`} />
          {!more && filled > 0
            ? t('bookmarks.moreOptionsFilled', { count: filled })
            : t('bookmarks.moreOptions')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('bookmarks.cancel')}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending
            ? t('bookmarks.saving')
            : editing
              ? t('bookmarks.saveChanges')
              : t('bookmarks.save')}
        </Button>
      </div>
    </form>
  );
}
