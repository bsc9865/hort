import {
  DASHBOARD_COLORS,
  DASHBOARD_NAME_MAX,
  dashboardColorSchema,
  type DashboardColor,
  type DashboardGroup,
  type DashboardItem,
  type DashboardTab,
  type GroupSortMode,
} from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { dashboardApi, dashboardKeys } from '../../api/dashboard.js';
import { columnsOf, displayItems } from '../../lib/cockpit-order.js';
import { useMoveToCatalog } from '../../lib/use-catalog.js';
import { useCockpitMoves } from '../../lib/use-cockpit-moves.js';
import { validateRequired } from '../../lib/validation.js';
import { Button } from '../Button.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { TextField } from '../TextField.js';
import { useToast } from '../Toast.js';
import { ColorPicker } from './ColorPicker.js';
import { ConfirmDelete } from './ConfirmDelete.js';
import { itemTitle } from './GroupCard.js';
import { DIALOG_ACTIONS } from '../Dialog.js';

interface GroupFormProps {
  /** All tabs (for moving the group and its links); the group's tab is `tabId`. */
  tabs: DashboardTab[];
  tabId: string;
  /** Edit this group; omitted: create a new one. */
  group?: DashboardGroup;
  onSaved: () => void;
  onDeleted: () => void;
  onCancel: () => void;
}

type Moves = ReturnType<typeof useCockpitMoves>;

interface LinkRowProps {
  item: DashboardItem;
  index: number;
  count: number;
  group: DashboardGroup;
  tabs: DashboardTab[];
  moves: Moves;
}

/** One link in the group dialog: color, up/down, move to another group, catalog, remove. */
function LinkRow({ item, index, count, group, tabs, moves }: LinkRowProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const colorId = useId();
  const moveId = useId();
  const [target, setTarget] = useState('');
  const title = itemTitle(item);
  const catalog = useMoveToCatalog();
  const manual = group.sortMode === 'manual';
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
    <li className="flex flex-col gap-1.5 py-2 text-sm">
      <span className="truncate font-medium">{title}</span>
      <ErrorAlert error={catalog.error} />
      <div className="flex flex-wrap items-center gap-1.5">
        {manual ? (
          <>
            <Button
              variant="secondary"
              className="px-2 py-1 text-xs"
              aria-label={t('cockpit.moveUpLabel', { title })}
              disabled={index === 0}
              onClick={() => {
                void moves.moveItemTo(item.id, group.id, index - 1);
              }}
            >
              ↑
            </Button>
            <Button
              variant="secondary"
              className="px-2 py-1 text-xs"
              aria-label={t('cockpit.moveDownLabel', { title })}
              disabled={index === count - 1}
              onClick={() => {
                void moves.moveItemTo(item.id, group.id, index + 1);
              }}
            >
              ↓
            </Button>
          </>
        ) : null}
        <label htmlFor={colorId} className="sr-only">
          {t('cockpit.linkColorLabel', { title })}
        </label>
        <select
          id={colorId}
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
        <label htmlFor={moveId} className="sr-only">
          {t('cockpit.moveToGroupLabel', { title })}
        </label>
        <select
          id={moveId}
          value={target}
          onChange={(event) => {
            setTarget(event.target.value);
          }}
          className="max-w-44 rounded-md border border-border bg-surface px-2 py-1 text-xs"
        >
          <option value="">{t('cockpit.chooseGroup')}</option>
          {tabs.map((tab) => (
            <optgroup key={tab.id} label={tab.name}>
              {tab.groups
                .filter((g) => g.id !== group.id)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <Button
          variant="secondary"
          className="px-2 py-1 text-xs"
          disabled={target === ''}
          onClick={() => {
            void moves.moveItemTo(item.id, target, Number.MAX_SAFE_INTEGER).then((moved) => {
              toast(moved ? t('cockpit.moved') : t('cockpit.alreadyInTarget'));
            });
          }}
        >
          {t('cockpit.move')}
        </Button>
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          aria-label={t('catalog.toCatalogLabel', { title })}
          onClick={() => {
            void catalog.moveToCatalog(item.bookmark.id);
          }}
        >
          {t('catalog.toCatalog')}
        </Button>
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
      </div>
    </li>
  );
}

export function GroupForm({ tabs, tabId, group, onSaved, onDeleted, onCancel }: GroupFormProps) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const moves = useCockpitMoves();
  const columnId = useId();
  const tabSelectId = useId();
  const sortName = useId();
  const [name, setName] = useState(group?.name ?? '');
  const [color, setColor] = useState<DashboardColor | null>(group?.color ?? null);
  const [targetTabId, setTargetTabId] = useState(tabId);
  const targetTab = tabs.find((tab) => tab.id === targetTabId);
  const columns = targetTab?.columns ?? 1;
  const [column, setColumn] = useState(group?.column ?? 1);
  const [sortMode, setSortMode] = useState<GroupSortMode>(group?.sortMode ?? 'manual');
  const [nameError, setNameError] = useState<string>();

  const invalidate = () => queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
  const save = useMutation({
    mutationFn: () => {
      const values = { name: name.trim(), color, column: Math.min(column, columns), sortMode };
      return group
        ? dashboardApi.updateGroup(group.id, {
            ...values,
            ...(targetTabId !== group.tabId ? { tabId: targetTabId } : {}),
          })
        : dashboardApi.createGroup({ tabId: targetTabId, ...values });
    },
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

  // Live position of the group in its column (for the up/down buttons).
  const ownTab = tabs.find((tab) => tab.id === group?.tabId);
  const columnGroups =
    group && ownTab ? (columnsOf(ownTab)[Math.min(group.column, ownTab.columns) - 1] ?? []) : [];
  const position = group ? columnGroups.findIndex((g) => g.id === group.id) : -1;
  const items = group ? displayItems(group, i18n.language) : [];

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert
        error={save.error ?? remove.error ?? moves.error}
        fields={{ name: t('cockpit.name') }}
      />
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
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor={tabSelectId} className="text-sm font-medium">
            {t('cockpit.tab')}
          </label>
          <select
            id={tabSelectId}
            value={targetTabId}
            onChange={(event) => {
              setTargetTabId(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            {tabs.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={columnId} className="text-sm font-medium">
            {t('cockpit.column')}
          </label>
          <select
            id={columnId}
            value={Math.min(column, columns)}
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
      </div>

      {group && position >= 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t('cockpit.positionInColumn')}</span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="text-xs"
              disabled={position === 0}
              onClick={() => {
                void moves.moveGroupTo(group.tabId, group.id, group.column, position - 1);
              }}
            >
              ↑ {t('cockpit.groupUp')}
            </Button>
            <Button
              variant="secondary"
              className="text-xs"
              disabled={position === columnGroups.length - 1}
              onClick={() => {
                void moves.moveGroupTo(group.tabId, group.id, group.column, position + 1);
              }}
            >
              ↓ {t('cockpit.groupDown')}
            </Button>
          </div>
        </div>
      ) : null}

      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-medium">{t('cockpit.sortMode')}</legend>
        {(['manual', 'alpha'] as const).map((mode) => (
          <label key={mode} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={sortName}
              checked={sortMode === mode}
              onChange={() => {
                setSortMode(mode);
              }}
            />
            {mode === 'manual' ? t('cockpit.sortManual') : t('cockpit.sortAlpha')}
          </label>
        ))}
      </fieldset>

      {group && items.length > 0 ? (
        <section aria-labelledby={`${columnId}-links`} className="flex flex-col gap-1">
          <h3 id={`${columnId}-links`} className="text-sm font-medium">
            {t('cockpit.linksInGroup')}
          </h3>
          <ul className="divide-y divide-border rounded-md border border-border px-3">
            {items.map((item, index) => (
              <LinkRow
                key={item.id}
                item={item}
                index={index}
                count={items.length}
                group={group}
                tabs={tabs}
                moves={moves}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {group ? (
        <ConfirmDelete
          label={t('cockpit.deleteGroup')}
          question={t('cockpit.deleteGroupConfirm')}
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
