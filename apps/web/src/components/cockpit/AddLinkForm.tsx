import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys, previewLink } from '../../api/bookmarks.js';
import { dashboardApi, dashboardKeys } from '../../api/dashboard.js';
import { focusField } from '../../lib/form.js';
import { toHttpUrl } from '../../lib/url.js';
import { useDebounced } from '../../lib/use-debounced.js';
import { Button } from '../Button.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { TextField } from '../TextField.js';
import { DIALOG_ACTIONS } from '../Dialog.js';

interface AddLinkFormProps {
  groupId: string;
  onSaved: () => void;
  onCancel: () => void;
}

/** Adds a link to a cockpit group; an already saved bookmark with that address is reused. */
export function AddLinkForm({ groupId, onSaved, onCancel }: AddLinkFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState('');
  const [titleInput, setTitleInput] = useState<string | null>(null);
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

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const valid = toHttpUrl(url);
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
      <ErrorAlert error={save.error} />
      <TextField
        label={t('bookmarks.url')}
        name="url"
        type="url"
        inputMode="url"
        required
        value={url}
        error={urlError}
        hint={t('bookmarks.urlHint')}
        onChange={(event) => {
          setUrl(event.target.value);
          setUrlError(undefined);
        }}
      />
      <div role="status" className="min-h-5 text-sm text-muted">
        {statusText}
      </div>
      <TextField
        label={t('bookmarks.title')}
        name="title"
        maxLength={500}
        value={title}
        onChange={(event) => {
          setTitleInput(event.target.value);
        }}
      />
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
