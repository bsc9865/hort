import {
  DASHBOARD_COLORS,
  dashboardColorSchema,
  type DashboardColor,
  type DashboardGroup,
  type DashboardItem,
} from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { dashboardApi, dashboardKeys } from '../../api/dashboard.js';
import { hostname } from '../../lib/url.js';
import { validateRequired } from '../../lib/validation.js';
import { Button } from '../Button.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { TextField } from '../TextField.js';
import { useToast } from '../Toast.js';
import { ColorPicker } from './ColorPicker.js';
import { ConfirmDelete } from './ConfirmDelete.js';

interface GroupFormProps {
  tabId: string;
  /** Number of columns of the tab (limits the column choice). */
  columns: number;
  /** Edit this group; omitted: create a new one. */
  group?: DashboardGroup;
  onSaved: () => void;
  onDeleted: () => void;
  onCancel: () => void;
}

const itemTitle = (item: DashboardItem) => item.bookmark.title || hostname(item.bookmark.url);

function LinkRow({ item }: { item: DashboardItem }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const selectId = useId();
  const title = itemTitle(item);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
  const recolor = useMutation({
    mutationFn: (color: DashboardColor | null) => dashboardApi.updateItem(item.id, { color }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: () => dashboardApi.deleteItem(item.id),
    onSuccess: async () => {
      await invalidate();
      toast(t('cockpit.linkRemoved'));
    },
  });
  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <label htmlFor={selectId} className="sr-only">
        {t('cockpit.linkColorLabel', { title })}
      </label>
      <select
        id={selectId}
        value={item.color ?? ''}
        onChange={(event) => {
          const parsed = dashboardColorSchema.safeParse(event.target.value);
          recolor.mutate(parsed.success ? parsed.data : null);
        }}
        className="rounded-md border border-border bg-surface px-2 py-1 text-xs"
      >
        <option value="">{t('cockpit.colorNone')}</option>
        {DASHBOARD_COLORS.map((color) => (
          <option key={color} value={color}>
            {t(`cockpit.colors.${color}`)}
          </option>
        ))}
      </select>
      <Button
        variant="ghost"
        className="px-2 py-1 text-xs"
        aria-label={t('cockpit.removeLinkLabel', { title })}
        disabled={remove.isPending}
        onClick={() => {
          remove.mutate();
        }}
      >
        {t('cockpit.remove')}
      </Button>
    </li>
  );
}

export function GroupForm({ tabId, columns, group, onSaved, onDeleted, onCancel }: GroupFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const columnId = useId();
  const [name, setName] = useState(group?.name ?? '');
  const [color, setColor] = useState<DashboardColor | null>(group?.color ?? null);
  const [column, setColumn] = useState(Math.min(group?.column ?? 1, columns));
  const [nameError, setNameError] = useState<string>();

  const invalidate = () => queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
  const save = useMutation({
    mutationFn: () =>
      group
        ? dashboardApi.updateGroup(group.id, { name: name.trim(), color, column })
        : dashboardApi.createGroup({ tabId, name: name.trim(), color, column }),
    onSuccess: async () => {
      await invalidate();
      onSaved();
    },
  });
  const remove = useMutation({
    mutationFn: () => dashboardApi.deleteGroup(group?.id ?? ''),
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

  // Edit mode reads the live group from the cache so recolor/remove updates show at once.
  const liveItems = group?.items ?? [];

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert error={save.error ?? remove.error} />
      <TextField
        label={t('cockpit.name')}
        name="name"
        required
        maxLength={100}
        value={name}
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <ColorPicker value={color} onChange={setColor} />
      <div className="flex flex-col gap-1">
        <label htmlFor={columnId} className="text-sm font-medium">
          {t('cockpit.column')}
        </label>
        <select
          id={columnId}
          value={column}
          onChange={(event) => {
            setColumn(Number(event.target.value));
          }}
          className="w-24 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          {Array.from({ length: columns }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>

      {group && liveItems.length > 0 ? (
        <section aria-labelledby={`${columnId}-links`} className="flex flex-col gap-1">
          <h3 id={`${columnId}-links`} className="text-sm font-medium">
            {t('cockpit.linksInGroup')}
          </h3>
          <ul className="divide-y divide-border rounded-md border border-border px-3">
            {liveItems.map((item) => (
              <LinkRow key={item.id} item={item} />
            ))}
          </ul>
        </section>
      ) : null}

      {group ? (
        <ConfirmDelete
          question={t('cockpit.deleteGroupConfirm')}
          pending={remove.isPending}
          onConfirm={() => {
            remove.mutate();
          }}
        />
      ) : null}
      <div className="flex justify-end gap-2">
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
