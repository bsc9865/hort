import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { DashboardGroup, DashboardItem, DashboardTab } from '@hort/shared';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { filterGroups, matchCounts } from '../../lib/cockpit-filter.js';
import { columnsOf } from '../../lib/cockpit-order.js';
import { GRID_COLUMNS } from '../../lib/palette.js';
import { useMoveToCatalog } from '../../lib/use-catalog.js';
import { useCockpitMoves } from '../../lib/use-cockpit-moves.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { useToast } from '../Toast.js';
import { GroupCard, type DragData } from './GroupCard.js';
import { TabBar, tabButtonId, tabPanelId } from './TabBar.js';

/** Which drop targets each kind of draggable may land on. */
const ACCEPTS: Record<string, DragData['type'][]> = {
  item: ['item', 'group-drop', 'tab', 'catalog'],
  group: ['group', 'column'],
  tab: ['tab'],
};

const dataOf = (value: unknown) => value as DragData | undefined;

/** Pointer position first (precise for nested targets), nearest center as fallback. */
const collisionDetection: CollisionDetection = (args) => {
  const accepted = ACCEPTS[dataOf(args.active.data.current)?.type ?? ''] ?? [];
  const droppableContainers = args.droppableContainers.filter((container) =>
    accepted.includes(dataOf(container.data.current)?.type ?? 'tab'),
  );
  const within = pointerWithin({ ...args, droppableContainers });
  if (within.length > 0) {
    // The floating catalog zone covers what is below it; then prefer concrete links over the
    // surrounding group drop zone.
    return [...within].sort((a, b) => {
      const rank = (id: string | number) =>
        id === 'catalog' ? -1 : String(id).startsWith('item:') ? 0 : 1;
      return rank(a.id) - rank(b.id);
    });
  }
  return closestCenter({ ...args, droppableContainers });
};

function Column({
  tabId,
  column,
  empty,
  children,
}: {
  tabId: string;
  column: number;
  /** No groups (and no filter hiding them): say how the column gets filled. */
  empty: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { setNodeRef, isOver, active } = useDroppable({
    id: `column:${tabId}:${String(column)}`,
    data: {
      type: 'column',
      column,
      name: `${t('cockpit.column')} ${String(column)}`,
    } satisfies DragData,
  });
  const groupOver = isOver && dataOf(active?.data.current)?.type === 'group';
  return (
    <div
      ref={setNodeRef}
      className={`flex min-h-24 flex-col gap-5 rounded-lg ${groupOver ? 'bg-surface/60 ring-2 ring-accent ring-offset-4 ring-offset-bg' : ''}`}
    >
      {children}
      {/* A new, still empty column (e.g. after adding one) says how it gets filled. */}
      {empty ? (
        <p className="hidden min-h-24 items-center justify-center rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted md:flex">
          {t('cockpit.emptyColumn')}
        </p>
      ) : null}
    </div>
  );
}

/** Appears while a link is dragged: dropping it there moves its bookmark to the catalog. */
function CatalogDropZone() {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({
    id: 'catalog',
    data: { type: 'catalog', name: t('catalog.catalog') } satisfies DragData,
  });
  return (
    <div
      ref={setNodeRef}
      data-testid="catalog-drop-zone"
      className={`fixed inset-x-0 bottom-4 z-40 mx-auto w-fit rounded-xl border-2 border-dashed px-6 py-4 text-sm font-medium shadow-lg ${isOver ? 'border-accent bg-accent text-accent-fg' : 'border-border bg-surface'}`}
    >
      {t('catalog.dropZone')}
    </div>
  );
}

interface CockpitBoardProps {
  tabs: DashboardTab[];
  tab: DashboardTab;
  onSelectTab: (tabId: string) => void;
  onAddLink: (group: DashboardGroup) => void;
  onEditGroup: (group: DashboardGroup) => void;
  onEditLink: (item: DashboardItem) => void;
  onMoveLink: (item: DashboardItem, group: DashboardGroup) => void;
  emptyTabText: string;
  /** Folded quick filter words; empty shows everything. */
  filter?: string[];
  /** Shown instead of the groups when the filter leaves nothing in this tab. */
  noMatches?: ReactNode;
}

export function CockpitBoard({
  tabs,
  tab,
  onSelectTab,
  onAddLink,
  onEditGroup,
  onEditLink,
  onMoveLink,
  emptyTabText,
  filter = [],
  noMatches = null,
}: CockpitBoardProps) {
  const filtering = filter.length > 0;
  const shown = filtering ? { ...tab, groups: filterGroups(tab.groups, filter) } : tab;
  const { t } = useTranslation();
  const toast = useToast();
  const moves = useCockpitMoves();
  const catalog = useMoveToCatalog();
  const [dragging, setDragging] = useState<DragData | null>(null);
  const sensors = useSensors(
    // A small distance keeps plain clicks on links working.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Press-and-hold on touch screens, so swiping still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('cockpit.dnd.pickedUp', { name: dataOf(active.data.current)?.name ?? '' }),
    onDragOver: ({ active, over }) =>
      over
        ? t('cockpit.dnd.over', {
            name: dataOf(active.data.current)?.name ?? '',
            target: dataOf(over.data.current)?.name ?? '',
          })
        : undefined,
    onDragEnd: ({ active }) =>
      t('cockpit.dnd.dropped', { name: dataOf(active.data.current)?.name ?? '' }),
    onDragCancel: ({ active }) =>
      t('cockpit.dnd.cancelled', { name: dataOf(active.data.current)?.name ?? '' }),
  };

  const groupById = (id: string) =>
    tabs.flatMap((candidate) => candidate.groups).find((g) => g.id === id);

  async function onDragEnd({ active, over }: DragEndEvent) {
    setDragging(null);
    const from = dataOf(active.data.current);
    const to = dataOf(over?.data.current);
    if (!from || !to) return;

    if (from.type === 'item') {
      if (to.type === 'catalog') {
        await catalog.moveToCatalog(from.bookmarkId);
        return;
      }
      let groupId: string | undefined;
      let index = Number.MAX_SAFE_INTEGER;
      if (to.type === 'item') {
        const target = groupById(to.groupId);
        // Dropping inside an alphabetical group cannot change its order.
        if (!target || (target.sortMode === 'alpha' && to.groupId === from.groupId)) return;
        groupId = target.id;
        index = target.items.findIndex((item) => item.id === to.itemId);
      } else if (to.type === 'group-drop') {
        groupId = to.groupId;
      } else if (to.type === 'tab') {
        groupId = tabs.find((candidate) => candidate.id === to.tabId)?.groups[0]?.id;
      }
      if (!groupId || (groupId === from.groupId && to.type !== 'item')) return;
      const origin = groupById(from.groupId);
      const originIndex = origin?.items.findIndex((item) => item.id === from.itemId) ?? -1;
      const moved = await moves.moveItemTo(from.itemId, groupId, index);
      if (!moved && groupId !== from.groupId) toast(t('cockpit.alreadyInTarget'));
      // Into another group: say where it went, with a way back to its old place.
      if (moved && groupId !== from.groupId && origin) {
        toast(t('cockpit.movedTo', { name: from.name, group: groupById(groupId)?.name ?? '' }), {
          action: {
            label: t('bookmarks.undo'),
            onClick: () => {
              void moves.moveItemTo(from.itemId, origin.id, Math.max(originIndex, 0));
            },
          },
        });
      }
      return;
    }

    if (from.type === 'group') {
      if (to.type === 'group') {
        const target = groupById(to.groupId);
        if (target?.tabId !== tab.id) return;
        const column = Math.min(target.column, tab.columns);
        const index = (columnsOf(tab)[column - 1] ?? []).findIndex((g) => g.id === target.id);
        await moves.moveGroupTo(tab.id, from.groupId, column, index);
      } else if (to.type === 'column') {
        await moves.moveGroupTo(tab.id, from.groupId, to.column, Number.MAX_SAFE_INTEGER);
      }
      return;
    }

    if (from.type === 'tab' && to.type === 'tab') {
      await moves.moveTabTo(
        from.tabId,
        tabs.findIndex((candidate) => candidate.id === to.tabId),
      );
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('cockpit.dnd.instructions') },
      }}
      onDragStart={({ active }: DragStartEvent) => {
        moves.clearError();
        setDragging(dataOf(active.data.current) ?? null);
      }}
      onDragCancel={() => {
        setDragging(null);
      }}
      onDragEnd={(event) => {
        void onDragEnd(event);
      }}
    >
      <ErrorAlert error={moves.error ?? catalog.error} />
      <TabBar
        tabs={tabs}
        selectedId={tab.id}
        onSelect={onSelectTab}
        matchCounts={filtering ? matchCounts(tabs, filter) : undefined}
      />
      <div role="tabpanel" id={tabPanelId(tab.id)} aria-labelledby={tabButtonId(tab.id)}>
        {tab.groups.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted">
            {emptyTabText}
          </p>
        ) : filtering && shown.groups.length === 0 ? (
          noMatches
        ) : (
          <div className={`grid gap-5 ${GRID_COLUMNS[tab.columns] ?? GRID_COLUMNS[3] ?? ''}`}>
            {columnsOf(shown).map((groups, index) => (
              <Column
                key={`column-${String(index + 1)}`}
                tabId={tab.id}
                column={index + 1}
                empty={groups.length === 0 && !filtering}
              >
                <SortableContext
                  items={groups.map((g) => `group:${g.id}`)}
                  strategy={verticalListSortingStrategy}
                >
                  {groups.map((group) => (
                    <GroupCard
                      key={group.id}
                      group={group}
                      filtering={filtering}
                      onAddLink={onAddLink}
                      onEdit={onEditGroup}
                      onEditLink={onEditLink}
                      onMoveLink={onMoveLink}
                    />
                  ))}
                </SortableContext>
              </Column>
            ))}
          </div>
        )}
      </div>
      {dragging?.type === 'item' ? <CatalogDropZone /> : null}
      <DragOverlay dropAnimation={null}>
        {dragging ? (
          <div className="max-w-64 truncate rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium shadow-lg">
            {dragging.name}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
