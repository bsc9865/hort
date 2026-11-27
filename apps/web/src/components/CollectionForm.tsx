import {
  COLLECTION_NAME_MAX,
  DASHBOARD_COLORS,
  dashboardColorSchema,
  type CollectionSummary,
  type DashboardColor,
} from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { collectionApi, collectionKeys, collectionsQuery } from '../api/collections.js';
import { validateRequired } from '../lib/validation.js';
import { Button } from './Button.js';
import { ConfirmDelete } from './cockpit/ConfirmDelete.js';
import { CollectionMembers } from './CollectionMembers.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';
import { DIALOG_ACTIONS } from './Dialog.js';

interface CollectionFormProps {
  /** Edit this collection; omitted: create a new one. */
  collection?: CollectionSummary;
  /** Parent preselected for a new collection. */
  parentId?: string | null;
  onSaved: (collection: CollectionSummary) => void;
  onDeleted?: () => void;
  onCancel: () => void;
}

/** Create or edit a collection: name, place in the tree, color; delete with confirmation. */
export function CollectionForm({
  collection,
  parentId: initialParent = null,
  onSaved,
  onDeleted,
  onCancel,
}: CollectionFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const parentSelectId = useId();
  const colorSelectId = useId();
  const all = useQuery(collectionsQuery).data ?? [];
  const [name, setName] = useState(collection?.name ?? '');
  const [parentId, setParentId] = useState<string | null>(collection?.parentId ?? initialParent);
  const [color, setColor] = useState<DashboardColor | null>(collection?.color ?? null);
  const [nameError, setNameError] = useState<string>();

  // A collection cannot move into itself or below itself.
  const excluded = new Set<string>();
  if (collection) {
    excluded.add(collection.id);
    for (const item of all) {
      if (item.parentId && excluded.has(item.parentId)) excluded.add(item.id);
    }
  }
  const parents = all.filter((item) => !excluded.has(item.id));

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
    ]);
  const save = useMutation({
    mutationFn: () =>
      collection
        ? collectionApi.update(collection.id, { name: name.trim(), parentId, color })
        : collectionApi.create({ name: name.trim(), parentId, color }),
    onSuccess: async (saved) => {
      await invalidate();
      toast(collection ? t('collections.saved') : t('collections.created'));
      onSaved(saved);
    },
  });
  const remove = useMutation({
    mutationFn: () => collectionApi.remove(collection?.id ?? ''),
    onSuccess: async ({ collectionsDeleted }) => {
      await invalidate();
      toast(t('collections.deleted', { count: collectionsDeleted }));
      onDeleted?.();
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const error = validateRequired(name.trim(), t);
    setNameError(error);
    if (!error) save.mutate();
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={save.error ?? remove.error} />
      <TextField
        label={t('collections.name')}
        name="name"
        required
        maxLength={COLLECTION_NAME_MAX}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
        }}
        error={nameError}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={parentSelectId} className="text-sm font-medium">
          {t('collections.parent')}
        </label>
        <select
          id={parentSelectId}
          value={parentId ?? ''}
          onChange={(event) => {
            setParentId(event.target.value === '' ? null : event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          <option value="">{t('collections.topLevel')}</option>
          {parents.map((item) => (
            <option key={item.id} value={item.id}>
              {item.path}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={colorSelectId} className="text-sm font-medium">
          {t('collections.color')}
        </label>
        <select
          id={colorSelectId}
          value={color ?? ''}
          onChange={(event) => {
            const parsed = dashboardColorSchema.safeParse(event.target.value);
            setColor(parsed.success ? parsed.data : null);
          }}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          <option value="">{t('cockpit.colorNone')}</option>
          {DASHBOARD_COLORS.map((value) => (
            <option key={value} value={value}>
              {t(`cockpit.colors.${value}`)}
            </option>
          ))}
        </select>
      </div>
      {collection ? (
        <CollectionMembers collectionId={collection.id} name={collection.name} />
      ) : null}
      {collection ? (
        <ConfirmDelete
          question={t('collections.deleteQuestion', { name: collection.name })}
          pending={remove.isPending}
          onConfirm={() => {
            remove.mutate();
          }}
        />
      ) : null}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('collections.cancel')}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {collection ? t('collections.save') : t('collections.create')}
        </Button>
      </div>
    </form>
  );
}
