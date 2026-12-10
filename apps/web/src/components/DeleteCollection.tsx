import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { collectionApi, collectionKeys } from '../api/collections.js';
import { dashboardKeys } from '../api/dashboard.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

interface DeleteCollectionProps {
  collection: { id: string; name: string };
  /** Show the question right away (in a dialog of its own) instead of a Delete button first. */
  asking?: boolean;
  /** No bookmarks and no sub-collections: a plain question, nothing to choose. */
  empty?: boolean;
  onCancel?: () => void;
  onDeleted: () => void;
}

/**
 * Deleting a collection with its sub-collections, asking what happens to the bookmarks: they
 * stay in the library (default) or go to the trash with it – restorable from there.
 */
export function DeleteCollection({
  collection,
  asking: startAsking = false,
  empty = false,
  onCancel,
  onDeleted,
}: DeleteCollectionProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const name = useId();
  const [asking, setAsking] = useState(startAsking);
  const [bookmarks, setBookmarks] = useState<'keep' | 'trash'>('keep');
  const remove = useMutation({
    mutationFn: () => collectionApi.remove(collection.id, bookmarks),
    onSuccess: async ({ collectionsDeleted, bookmarksTrashed }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]);
      const deleted = t('collections.deleted', { count: collectionsDeleted });
      toast(
        bookmarksTrashed > 0
          ? `${deleted} ${t('collections.bookmarksTrashed', { count: bookmarksTrashed })}`
          : deleted,
      );
      onDeleted();
    },
  });

  if (!asking) {
    return (
      <Button
        variant="ghost"
        className="self-start text-danger"
        onClick={() => {
          setAsking(true);
        }}
      >
        {t('collections.delete')}
      </Button>
    );
  }
  const option = 'flex items-start gap-2 text-sm';
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-md border border-danger bg-danger-bg p-3 text-sm"
    >
      <ErrorAlert error={remove.error} />
      <p className="font-medium">
        {empty
          ? t('collections.deleteEmptyQuestion', { name: collection.name })
          : t('collections.deleteQuestion', { name: collection.name })}
      </p>
      {empty ? null : (
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{t('collections.bookmarksChoice')}</legend>
          <label className={option}>
            <input
              type="radio"
              name={name}
              className="mt-0.5"
              checked={bookmarks === 'keep'}
              onChange={() => {
                setBookmarks('keep');
              }}
            />
            {t('collections.keepBookmarks')}
          </label>
          <label className={option}>
            <input
              type="radio"
              name={name}
              className="mt-0.5"
              checked={bookmarks === 'trash'}
              onChange={() => {
                setBookmarks('trash');
              }}
            />
            {t('collections.trashBookmarks')}
          </label>
        </fieldset>
      )}
      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            if (onCancel) onCancel();
            else setAsking(false);
          }}
        >
          {t('collections.cancel')}
        </Button>
        <Button
          className="bg-danger text-bg"
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate();
          }}
        >
          {t('collections.deleteConfirm')}
        </Button>
      </div>
    </div>
  );
}
