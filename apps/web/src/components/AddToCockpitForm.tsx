import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../api/bookmarks.js';
import { dashboardApi, dashboardKeys, dashboardQuery } from '../api/dashboard.js';
import { Button } from './Button.js';
import { DIALOG_ACTIONS } from './Dialog.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';

interface AddToCockpitFormProps {
  /** Places the bookmark(s) into the chosen group, e.g. `placeBookmark(id)`. */
  place: (groupId: string) => Promise<unknown>;
  onAdded: () => void;
  onCancel: () => void;
}

/** Choice in the select lists that opens the fields for something new. */
const NEW = '__new';
const selectClass = 'min-h-11 rounded-md border border-border bg-surface px-3 py-2 text-sm';

/** Places one bookmark into a cockpit group. */
export function placeBookmark(bookmarkId: string) {
  return (groupId: string) => dashboardApi.createItem({ groupId, bookmarkId });
}

/**
 * Places library or catalog bookmarks into a cockpit group (catalog bookmarks become active).
 * The group – and, if needed, its tab – can be created right here.
 */
export function AddToCockpitForm({ place, onAdded, onCancel }: AddToCockpitFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const dashboard = useQuery(dashboardQuery);
  const allTabs = dashboard.data?.tabs ?? [];
  const withGroups = allTabs.filter((tab) => tab.groups.length > 0);
  const [groupChoice, setGroupChoice] = useState('');
  const [tabChoice, setTabChoice] = useState('');
  const [groupName, setGroupName] = useState('');
  const [tabName, setTabName] = useState('');
  const [errors, setErrors] = useState<{ group?: string; tab?: string }>({});

  // Without any group yet, a new one is the only choice.
  const group = groupChoice || (withGroups[0]?.groups[0]?.id ?? NEW);
  const creatingGroup = group === NEW;
  const tab = tabChoice || (allTabs[0]?.id ?? NEW);
  const creatingTab = creatingGroup && tab === NEW;

  const add = useMutation({
    mutationFn: async () => {
      let groupId = group;
      if (creatingGroup) {
        const tabId = creatingTab
          ? (await dashboardApi.createTab({ name: tabName.trim() })).id
          : tab;
        groupId = (await dashboardApi.createGroup({ tabId, name: groupName.trim() })).id;
      }
      return place(groupId);
    },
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
    const next = {
      ...(creatingGroup && groupName.trim() === '' ? { group: t('validation.required') } : {}),
      ...(creatingTab && tabName.trim() === '' ? { tab: t('validation.required') } : {}),
    };
    setErrors(next);
    if (next.group === undefined && next.tab === undefined) add.mutate();
  }

  if (dashboard.isPending) return <p className="text-sm text-muted">{t('common.loading')}</p>;

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={dashboard.error ?? add.error} />
      {withGroups.length === 0 ? (
        <p className="text-sm text-muted">{t('catalog.firstGroup')}</p>
      ) : (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('catalog.group')}
          <select
            value={group}
            onChange={(event) => {
              setGroupChoice(event.target.value);
            }}
            className={selectClass}
          >
            {withGroups.map((each) => (
              <optgroup key={each.id} label={each.name}>
                {each.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value={NEW}>{t('catalog.newGroupOption')}</option>
          </select>
        </label>
      )}
      {creatingGroup ? (
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-bg p-4">
          <TextField
            label={t('catalog.newGroupName')}
            value={groupName}
            error={errors.group}
            onChange={(event) => {
              setGroupName(event.target.value);
            }}
          />
          {allTabs.length > 0 ? (
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('catalog.inTab')}
              <select
                value={tab}
                onChange={(event) => {
                  setTabChoice(event.target.value);
                }}
                className={selectClass}
              >
                {allTabs.map((each) => (
                  <option key={each.id} value={each.id}>
                    {each.name}
                  </option>
                ))}
                <option value={NEW}>{t('catalog.newTabOption')}</option>
              </select>
            </label>
          ) : null}
          {creatingTab ? (
            <TextField
              label={t('catalog.newTabName')}
              hint={allTabs.length === 0 ? t('catalog.firstTabHint') : undefined}
              value={tabName}
              error={errors.tab}
              onChange={(event) => {
                setTabName(event.target.value);
              }}
            />
          ) : null}
        </div>
      ) : null}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('cockpit.cancel')}
        </Button>
        <Button type="submit" disabled={add.isPending}>
          {t('catalog.add')}
        </Button>
      </div>
    </form>
  );
}
