import type { Bookmark } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, unwrap } from '../../api/client.js';
import { bookmarkKeys, previewLink } from '../../api/bookmarks.js';
import { dashboardApi, dashboardKeys } from '../../api/dashboard.js';
import { focusField } from '../../lib/form.js';
import { rankByName } from '../../lib/name-rank.js';
import { hostname, toHttpUrl } from '../../lib/url.js';
import { useDebounced } from '../../lib/use-debounced.js';
import { Button } from '../Button.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { FaviconTile } from '../FaviconTile.js';
import { TextField } from '../TextField.js';
import { DIALOG_ACTIONS } from '../Dialog.js';

interface AddLinkFormProps {
  groupId: string;
  onSaved: () => void;
  onCancel: () => void;
}

const SUGGESTIONS = 6;
/** Found before ranking by name, so a good name further down still makes it into the list. */
const SEARCH_POOL = 25;

/**
 * Adds a link to a cockpit group: paste an address (an already saved bookmark with it is
 * reused), or type a name and pick a saved bookmark from the library.
 */
export function AddLinkForm({ groupId, onSaved, onCancel }: AddLinkFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState('');
  const [titleInput, setTitleInput] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string>();

  const debounced = useDebounced(url, 400);
  const target = toHttpUrl(debounced);
  // Not an address: look for saved bookmarks by name instead.
  const words = target === null ? debounced.trim() : '';
  const saved = useQuery({
    queryKey: ['add-link-search', words],
    // Names and addresses only (no page text), more than shown, then by how well the name fits.
    queryFn: async ({ signal }): Promise<Bookmark[]> =>
      rankByName(
        (
          await unwrap(
            api.GET('/bookmarks', {
              params: { query: { q: words, mode: 'text', limit: SEARCH_POOL } },
              signal,
            }),
          )
        ).items,
        words,
      ).slice(0, SUGGESTIONS),
    enabled: words.length >= 2,
    placeholderData: (previous) => previous,
  });
  const suggestions = words.length >= 2 ? (saved.data ?? []) : [];
  const preview = useQuery({
    queryKey: ['link-preview', target],
    queryFn: ({ signal }) => previewLink(target ?? '', signal),
    enabled: target !== null,
    retry: false,
    staleTime: 10 * 60 * 1000,
  });
  const title = titleInput ?? preview.data?.title ?? '';
  const reused = preview.data?.existingBookmarkId != null;

  const save = useMutation({
    mutationFn: (valid: string) => dashboardApi.createItem({ groupId, url: valid, title }),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['link-preview'] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      ]);
      onSaved();
    },
  });

  const addSaved = useMutation({
    mutationFn: (bookmark: Bookmark) =>
      dashboardApi.createItem({ groupId, bookmarkId: bookmark.id }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      ]);
      onSaved();
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const valid = toHttpUrl(url);
    // Enter on a name takes the best saved match.
    const first = suggestions[0];
    if (!valid && first && words === url.trim()) {
      addSaved.mutate(first);
      return;
    }
    setUrlError(valid ? undefined : t('validation.urlInvalid'));
    if (valid) save.mutate(valid);
    else focusField(event.currentTarget, 'url');
  }

  const statusText = !target
    ? ''
    : preview.isFetching
      ? t('bookmarks.previewLoading')
      : preview.isError
        ? t('bookmarks.previewFailed')
        : reused
          ? t('cockpit.linkWillBeReused')
          : preview.data
            ? t('bookmarks.previewReady')
            : '';

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={save.error ?? addSaved.error} />
      <TextField
        label={t('cockpit.linkField')}
        name="url"
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        value={url}
        error={urlError}
        hint={t('cockpit.linkFieldHint')}
        onChange={(event) => {
          setUrl(event.target.value);
          setUrlError(undefined);
        }}
      />
      {/* Takes no room while silent (review 3, K2: a gap above the suggestions). */}
      <div role="status" className="text-sm text-muted empty:-mt-4">
        {words.length >= 2 && saved.isSuccess && suggestions.length === 0
          ? t('cockpit.noSaved')
          : statusText}
      </div>
      {suggestions.length > 0 ? (
        <section aria-label={t('cockpit.fromLibrary')} className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">{t('cockpit.fromLibrary')}</h3>
          <ul className="flex flex-col gap-0.5">
            {suggestions.map((bookmark) => {
              const name = bookmark.title || hostname(bookmark.url);
              return (
                <li key={bookmark.id}>
                  <button
                    type="button"
                    disabled={addSaved.isPending}
                    onClick={() => {
                      addSaved.mutate(bookmark);
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface-muted"
                  >
                    <FaviconTile
                      url={bookmark.url}
                      faviconUrl={bookmark.faviconUrl}
                      title={bookmark.title}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{name}</span>
                      <span className="block truncate text-xs text-muted">
                        {hostname(bookmark.url)}
                      </span>
                      {/* Adding it again would show it twice. */}
                      {bookmark.cockpitPlacements.length > 0 ? (
                        <span className="block truncate text-xs text-warn-ink">
                          {t('cockpit.alreadyInCockpit', {
                            places: bookmark.cockpitPlacements
                              .map((place) => place.groupName)
                              .join(', '),
                          })}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {/* The title only matters for a new address; a saved bookmark keeps its own. */}
      {suggestions.length === 0 ? (
        <TextField
          label={t('bookmarks.title')}
          name="title"
          maxLength={500}
          value={title}
          onChange={(event) => {
            setTitleInput(event.target.value);
          }}
        />
      ) : null}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('cockpit.cancel')}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {t('cockpit.addLink')}
        </Button>
      </div>
    </form>
  );
}
