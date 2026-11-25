import type { Bookmark } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { dashboardApi, dashboardKeys, dashboardQuery } from '../api/dashboard.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { DIALOG_ACTIONS } from './Dialog.js';

interface AddToCockpitFormProps {
  bookmark: Bookmark;
  onAdded: () => void;
  onCancel: () => void;
}

/** Places a library or catalog bookmark into a cockpit group (catalog bookmarks become active). */
export function AddToCockpitForm({ bookmark, onAdded, onCancel }: AddToCockpitFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const selectId = useId();
  const dashboard = useQuery(dashboardQuery);
  const tabs = (dashboard.data?.tabs ?? []).filter((tab) => tab.groups.length > 0);
  const [groupId, setGroupId] = useState('');
  const selected = groupId !== '' ? groupId : (tabs[0]?.groups[0]?.id ?? '');

  const add = useMutation({
    mutationFn: () => dashboardApi.createItem({ groupId: selected, bookmarkId: bookmark.id }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      ]);
      onAdded();
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected) add.mutate();
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={dashboard.error ?? add.error} />
      {dashboard.isPending ? <p className="text-sm text-muted">{t('common.loading')}</p> : null}
      {dashboard.data && tabs.length === 0 ? (
        <p className="text-sm">{t('catalog.noGroups')}</p>
      ) : null}
      {tabs.length > 0 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={selectId} className="text-sm font-medium">
            {t('catalog.group')}
          </label>
          <select
            id={selectId}
            value={selected}
            onChange={(event) => {
              setGroupId(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            {tabs.map((tab) => (
              <optgroup key={tab.id} label={tab.name}>
                {tab.groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      ) : null}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('cockpit.cancel')}
        </Button>
        <Button type="submit" disabled={!selected || add.isPending}>
          {t('catalog.add')}
        </Button>
      </div>
    </form>
  );
}
