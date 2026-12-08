import {
  COLLECTION_NAME_MAX,
  DASHBOARD_COLORS,
  SMART_QUERY_MAX,
  dashboardColorSchema,
  type CollectionSummary,
  type DashboardColor,
} from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import {
  collectionApi,
  collectionKeys,
  collectionsQuery,
  isSmartList,
} from '../api/collections.js';
import { validateRequired } from '../lib/validation.js';
import { Button } from './Button.js';
import { ConfirmDelete } from './cockpit/ConfirmDelete.js';
import { DeleteCollection } from './DeleteCollection.js';
import { IconPicker } from './IconPicker.js';
import { MergeCollection } from './MergeCollection.js';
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
  /** Creates a smart list with this saved search (ADR 0044). */
  smartQuery?: string;
  onSaved: (collection: CollectionSummary) => void;
  onDeleted?: () => void;
  onCancel: () => void;
}

/**
 * Create or edit a collection or smart list: name, place in the tree, color (and the saved search
 * of a smart list); delete with confirmation.
 */
export function CollectionForm({
  collection,
  parentId: initialParent = null,
  smartQuery: initialQuery,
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
  const [icon, setIcon] = useState<string | null>(collection?.icon ?? null);
  const [nameError, setNameError] = useState<string>();
  const initialSearch = collection ? collection.smartQuery : (initialQuery ?? null);
  const smart = initialSearch !== null;
  const [search, setSearch] = useState(initialSearch ?? '');
  const [searchError, setSearchError] = useState<string>();

  // A collection cannot move into itself or below itself.
  const excluded = new Set<string>();
  if (collection) {
    excluded.add(collection.id);
    for (const item of all) {
      if (item.parentId && excluded.has(item.parentId)) excluded.add(item.id);
    }
  }
  // Smart lists have no sub-collections.
  const parents = all.filter((item) => !excluded.has(item.id) && !isSmartList(item));

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
    ]);
  const save = useMutation({
    mutationFn: () => {
      const fields = {
        name: name.trim(),
        parentId,
        color,
        icon,
        ...(smart ? { smartQuery: search.trim() } : {}),
      };
      return collection
        ? collectionApi.update(collection.id, fields)
        : collectionApi.create(fields);
    },
    onSuccess: async (saved) => {
      await invalidate();
      toast(
        collection
          ? t('collections.saved')
          : smart
            ? t('smartLists.created')
            : t('collections.created'),
      );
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
    const queryError = smart ? validateRequired(search.trim(), t) : undefined;
    setNameError(error);
    setSearchError(queryError);
    if (!error && !queryError) save.mutate();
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
      {smart ? (
        <TextField
          label={t('smartLists.query')}
          hint={t('smartLists.queryHint')}
          name="smartQuery"
          required
          maxLength={SMART_QUERY_MAX}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
          error={searchError}
        />
      ) : null}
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
      <IconPicker value={icon} onChange={setIcon} />
      {collection && !smart ? (
        <CollectionMembers collectionId={collection.id} name={collection.name} />
      ) : null}
      {collection && !smart ? (
        <MergeCollection collection={collection} all={all} onMerged={onSaved} />
      ) : null}
      {collection && !smart ? (
        <DeleteCollection
          collection={collection}
          onDeleted={() => {
            onDeleted?.();
          }}
        />
      ) : null}
      {collection && smart ? (
        <ConfirmDelete
          question={t('smartLists.deleteQuestion', { name: collection.name })}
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
