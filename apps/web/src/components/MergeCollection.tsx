import type { CollectionSummary } from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { collectionApi, collectionKeys, isSmartList } from '../api/collections.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

/**
 * Merges a collection into another (after an import with similar folders, for instance): its
 * bookmarks and sub-collections move there and it is deleted – asked once before it happens.
 */
export function MergeCollection({
  collection,
  all,
  onMerged,
}: {
  collection: CollectionSummary;
  all: CollectionSummary[];
  onMerged: (target: CollectionSummary) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const selectId = useId();
  const [targetId, setTargetId] = useState('');
  const [asking, setAsking] = useState(false);
  // Not into itself, a sub-collection of it or a smart list.
  const below = new Set([collection.id]);
  for (const item of all) if (item.parentId && below.has(item.parentId)) below.add(item.id);
  const targets = all.filter((item) => !below.has(item.id) && !isSmartList(item));
  const target = targets.find((item) => item.id === targetId);
  const merge = useMutation({
    mutationFn: () => collectionApi.merge(collection.id, targetId),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      ]);
      toast(t('collections.merged', { name: collection.name, target: result.target.path }));
      onMerged(result.target);
    },
  });
  if (targets.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3 text-sm">
      <ErrorAlert error={merge.error} />
      <label htmlFor={selectId} className="font-medium">
        {t('collections.mergeInto')}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={selectId}
          value={targetId}
          onChange={(event) => {
            setTargetId(event.target.value);
            setAsking(false);
          }}
          className="max-w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          <option value="">{t('collections.mergeChoose')}</option>
          {targets.map((item) => (
            <option key={item.id} value={item.id}>
              {item.path}
            </option>
          ))}
        </select>
        <Button
          variant="secondary"
          disabled={!target}
          onClick={() => {
            setAsking(true);
          }}
        >
          {t('collections.merge')}
        </Button>
      </div>
      {asking && target ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-md border border-border bg-surface-muted p-3"
        >
          <p>{t('collections.mergeQuestion', { name: collection.name, target: target.path })}</p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(false);
              }}
            >
              {t('collections.cancel')}
            </Button>
            <Button
              disabled={merge.isPending}
              onClick={() => {
                merge.mutate();
              }}
            >
              {t('collections.mergeConfirm')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
