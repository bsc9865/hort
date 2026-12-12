import type { CollectionSummary, FromCollectionsResponse } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { collectionsQuery, isSmartList } from '../../api/collections.js';
import { dashboardApi, dashboardKeys } from '../../api/dashboard.js';
import { Button } from '../Button.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { TextField } from '../TextField.js';
import { DIALOG_ACTIONS } from '../Dialog.js';

interface FromCollectionsFormProps {
  onCreated: (result: FromCollectionsResponse) => void;
  onCancel: () => void;
}

/** Bookmarks in a collection and all its descendants. */
function totalCounts(collections: CollectionSummary[]): Map<string, number> {
  const children = new Map<string, CollectionSummary[]>();
  for (const c of collections) {
    if (c.parentId) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
  }
  const totals = new Map<string, number>();
  const total = (c: CollectionSummary): number =>
    c.bookmarkCount + (children.get(c.id) ?? []).reduce((sum, child) => sum + total(child), 0);
  for (const c of collections) totals.set(c.id, total(c));
  return totals;
}

export function FromCollectionsForm({ onCreated, onCancel }: FromCollectionsFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const collections = useQuery(collectionsQuery);
  // Smart lists hold no bookmarks to place (ADR 0044).
  const topLevel = (collections.data ?? []).filter((c) => c.parentId === null && !isSmartList(c));
  const totals = totalCounts(collections.data ?? []);
  // All top-level collections are preselected (the usual case after an import).
  const [deselected, setDeselected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string>();
  // Flat folders (no sub-collections) fit on one tab; nested ones as a tab each (ADR 0091).
  const nested = topLevel.some((c) => (collections.data ?? []).some((d) => d.parentId === c.id));
  const [chosenMode, setMode] = useState<'oneTab' | 'tabs' | null>(null);
  const mode = chosenMode ?? (nested ? 'tabs' : 'oneTab');
  const [tabName, setTabName] = useState(t('cockpit.fromCollectionsTabNameDefault'));
  const [nameError, setNameError] = useState<string>();

  const create = useMutation({
    mutationFn: (ids: string[]) =>
      dashboardApi.fromCollections(ids, {
        ...(mode === 'oneTab' ? { oneTab: tabName.trim() } : {}),
        looseGroupName: t('cockpit.fromCollectionsLooseGroup'),
      }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
      onCreated(result);
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const ids = topLevel.filter((c) => !deselected.has(c.id)).map((c) => c.id);
    setError(ids.length === 0 ? t('cockpit.fromCollectionsNone') : undefined);
    const nameMissing = mode === 'oneTab' && tabName.trim() === '';
    setNameError(nameMissing ? t('validation.required') : undefined);
    if (ids.length > 0 && !nameMissing) create.mutate(ids);
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('cockpit.fromCollectionsIntro')}</p>
      <ErrorAlert error={collections.error ?? create.error} />
      {collections.isPending ? <p className="text-sm text-muted">{t('common.loading')}</p> : null}
      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={error ? 'from-collections-error' : undefined}
      >
        <legend className="sr-only">{t('cockpit.fromCollectionsTitle')}</legend>
        {topLevel.map((collection) => (
          <label key={collection.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!deselected.has(collection.id)}
              onChange={(event) => {
                const next = new Set(deselected);
                if (event.target.checked) next.delete(collection.id);
                else next.add(collection.id);
                setDeselected(next);
              }}
            />
            <span className="font-medium">{collection.name}</span>
            <span className="text-muted">
              {t('cockpit.bookmarkCount', { count: totals.get(collection.id) ?? 0 })}
            </span>
          </label>
        ))}
      </fieldset>
      {error ? (
        <p id="from-collections-error" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('cockpit.fromCollectionsLayout')}</legend>
        {(['oneTab', 'tabs'] as const).map((value) => (
          <label
            key={value}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 text-sm"
          >
            <input
              type="radio"
              name="from-collections-mode"
              className="mt-1"
              checked={mode === value}
              onChange={() => {
                setMode(value);
              }}
            />
            <span className="font-medium">
              {t(
                value === 'oneTab'
                  ? 'cockpit.fromCollectionsOneTab'
                  : 'cockpit.fromCollectionsTabs',
              )}
            </span>
            <span className="col-start-2 text-muted">
              {t(
                value === 'oneTab'
                  ? 'cockpit.fromCollectionsOneTabHint'
                  : 'cockpit.fromCollectionsTabsHint',
              )}
            </span>
          </label>
        ))}
      </fieldset>
      {mode === 'oneTab' ? (
        <TextField
          label={t('cockpit.fromCollectionsTabName')}
          value={tabName}
          error={nameError}
          onChange={(event) => {
            setTabName(event.target.value);
          }}
        />
      ) : null}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('cockpit.cancel')}
        </Button>
        <Button type="submit" disabled={create.isPending || topLevel.length === 0}>
          {mode === 'oneTab'
            ? t('cockpit.fromCollectionsSubmitOne')
            : t('cockpit.fromCollectionsSubmit')}
        </Button>
      </div>
    </form>
  );
}
