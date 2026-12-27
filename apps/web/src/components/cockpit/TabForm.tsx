import {
  DASHBOARD_MAX_COLUMNS,
  DASHBOARD_NAME_MAX,
  type DashboardColor,
  type DashboardTab,
} from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { dashboardApi, dashboardKeys } from '../../api/dashboard.js';
import { moveTab } from '../../lib/cockpit-order.js';
import { validateRequired } from '../../lib/validation.js';
import { Button } from '../Button.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { TextField } from '../TextField.js';
import { ColorPicker } from './ColorPicker.js';
import { ConfirmDelete } from './ConfirmDelete.js';
import { DIALOG_ACTIONS } from '../Dialog.js';

interface TabFormProps {
  /** Edit this tab; omitted: create a new one. */
  tab?: DashboardTab;
  /** All tabs in order (for the position choice). */
  tabs: DashboardTab[];
  onSaved: (tabId: string) => void;
  onDeleted: () => void;
  onCancel: () => void;
}

export function TabForm({ tab, tabs, onSaved, onDeleted, onCancel }: TabFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const columnsId = useId();
  const positionId = useId();
  const currentPosition = tab ? tabs.findIndex((candidate) => candidate.id === tab.id) : -1;
  const [position, setPosition] = useState(currentPosition);
  const [name, setName] = useState(tab?.name ?? '');
  const [color, setColor] = useState<DashboardColor | null>(tab?.color ?? null);
  const [columns, setColumns] = useState(tab?.columns ?? 3);
  const [nameError, setNameError] = useState<string>();

  const invalidate = () => queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
  const save = useMutation({
    mutationFn: async () => {
      if (!tab) return dashboardApi.createTab({ name: name.trim(), color, columns });
      const saved = await dashboardApi.updateTab(tab.id, { name: name.trim(), color, columns });
      const reordered = position !== currentPosition ? moveTab({ tabs }, tab.id, position) : null;
      if (reordered) await dashboardApi.reorderTabs(reordered.tabIds);
      return saved;
    },
    onSuccess: async (saved) => {
      await invalidate();
      onSaved(saved.id);
    },
  });
  const remove = useMutation({
    mutationFn: () => dashboardApi.deleteTab(tab?.id ?? ''),
    onSuccess: async () => {
      await invalidate();
      onDeleted();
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
      <ErrorAlert error={save.error ?? remove.error} fields={{ name: t('cockpit.name') }} />
      <TextField
        label={t('cockpit.name')}
        name="name"
        required
        maxLength={DASHBOARD_NAME_MAX}
        value={name}
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <ColorPicker value={color} onChange={setColor} />
      <div className="flex flex-col gap-1">
        <label htmlFor={columnsId} className="text-sm font-medium">
          {t('cockpit.columns')}
        </label>
        <select
          id={columnsId}
          value={columns}
          onChange={(event) => {
            setColumns(Number(event.target.value));
          }}
          className="w-24 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          {Array.from({ length: DASHBOARD_MAX_COLUMNS }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
      {tab && tabs.length > 1 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={positionId} className="text-sm font-medium">
            {t('cockpit.tabPosition')}
          </label>
          <select
            id={positionId}
            value={position}
            onChange={(event) => {
              setPosition(Number(event.target.value));
            }}
            className="w-24 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            {tabs.map((candidate, index) => (
              <option key={candidate.id} value={index}>
                {index + 1}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {tab ? (
        <ConfirmDelete
          question={t('cockpit.deleteTabConfirm')}
          pending={remove.isPending}
          onConfirm={() => {
            remove.mutate();
          }}
        />
      ) : null}
      <div className={DIALOG_ACTIONS}>
        <Button variant="secondary" onClick={onCancel}>
          {t('cockpit.cancel')}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {t('cockpit.save')}
        </Button>
      </div>
    </form>
  );
}
