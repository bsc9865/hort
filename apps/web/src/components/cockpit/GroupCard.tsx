import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { DashboardGroup, DashboardItem } from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { dashboardApi, dashboardKeys } from '../../api/dashboard.js';
import { useMoveToCatalog } from '../../lib/use-catalog.js';
import { EditIcon, MoreIcon } from '../icons.js';
import { Menu, MENU_ITEM } from '../Menu.js';
import { useCockpitMoves } from '../../lib/use-cockpit-moves.js';
import { useToast } from '../Toast.js';
import { displayItems } from '../../lib/cockpit-order.js';
import { PALETTE_BG } from '../../lib/palette.js';
import { FaviconTile } from '../FaviconTile.js';
import { hostname } from '../../lib/url.js';
import { openTracking } from '../../lib/opens.js';
import { Button } from '../Button.js';

export const itemTitle = (item: DashboardItem) =>
  item.bookmark.title || hostname(item.bookmark.url);

/** Data attached to draggables/droppables; the board's drop logic reads it. */
export type DragData =
  | { type: 'item'; itemId: string; bookmarkId: string; groupId: string; name: string }
  | { type: 'catalog'; name: string }
  | { type: 'group-drop'; groupId: string; name: string }
  | { type: 'group'; groupId: string; tabId: string; name: string }
  | { type: 'column'; column: number; name: string }
  | { type: 'tab'; tabId: string; name: string };

interface GroupCardProps {
  group: DashboardGroup;
  /** While the quick filter is active, links and groups cannot be dragged. */
  filtering?: boolean;
  onAddLink: (group: DashboardGroup) => void;
  onEdit: (group: DashboardGroup) => void;
  /** Edit the bookmark behind a link (its "…" menu). */
  onEditLink: (item: DashboardItem) => void;
  /** Move a link to another group (its "…" menu). */
  onMoveLink: (item: DashboardItem, group: DashboardGroup) => void;
}

/**
 * The "…" menu of one cockpit link: edit, move, catalog, remove – without the group dialog.
 * Shown on hover and keyboard focus; always on touch screens.
 */
function LinkMenu({
  item,
  group,
  title,
  onEdit,
  onMove,
}: {
  item: DashboardItem;
  group: DashboardGroup;
  title: string;
  onEdit: () => void;
  onMove: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const catalog = useMoveToCatalog();
  const moves = useCockpitMoves();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
  const remove = useMutation({
    mutationFn: () => dashboardApi.deleteItem(item.id),
    onSuccess: async () => {
      await invalidate();
      toast(t('cockpit.linkRemovedKept'), {
        action: {
          label: t('bookmarks.undo'),
          onClick: () => {
            // Back to its old place, not to the end of the group.
            const index = group.items.findIndex((candidate) => candidate.id === item.id);
            void dashboardApi
              .createItem({ groupId: group.id, bookmarkId: item.bookmark.id })
              .then(async (created) => {
                await invalidate();
                if (index >= 0) await moves.moveItemTo(created.id, group.id, index);
              });
          },
        },
      });
    },
  });
  return (
    // Pressing the menu must not start dragging the link (dnd-kit listens on the row); the
    // handlers only stop that, the button inside is the interactive element.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <span
      className="shrink-0 opacity-0 group-focus-within/link:opacity-100 group-hover/link:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100"
      onMouseDown={(event) => {
        event.stopPropagation();
      }}
      onTouchStart={(event) => {
        event.stopPropagation();
      }}
    >
      <Menu
        label={t('cockpit.linkActions', { title })}
        button={<MoreIcon />}
        buttonClassName="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-bg hover:text-fg"
      >
        {(close) => (
          <>
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => {
                close();
                onEdit();
              }}
            >
              {t('cockpit.editLink')}
            </button>
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => {
                close();
                onMove();
              }}
            >
              {t('cockpit.moveLink')}
            </button>
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => {
                close();
                void catalog.moveToCatalog(item.bookmark.id);
              }}
            >
              {t('catalog.toCatalog')}
            </button>
            <button
              type="button"
              role="menuitem"
              className={`${MENU_ITEM} text-danger`}
              onClick={() => {
                close();
                remove.mutate();
              }}
            >
              {t('cockpit.removeFromCockpit')}
            </button>
          </>
        )}
      </Menu>
    </span>
  );
}

/**
 * Pointer/touch drag only (listeners without the keyboard attributes): keeps one tab stop per
 * link. Keyboard users move links through the group dialog instead.
 */
function SortableLink({
  item,
  group,
  disabled,
  onEditLink,
  onMoveLink,
}: {
  item: DashboardItem;
  group: DashboardGroup;
  disabled: boolean;
  onEditLink: GroupCardProps['onEditLink'];
  onMoveLink: GroupCardProps['onMoveLink'];
}) {
  const groupId = group.id;
  const { t } = useTranslation();
  const { bookmark } = item;
  const title = itemTitle(item);
  const data: DragData = {
    type: 'item',
    itemId: item.id,
    bookmarkId: item.bookmark.id,
    groupId,
    name: title,
  };
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: `item:${item.id}`,
    data,
    disabled,
  });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group/link flex touch-manipulation items-center gap-1 ${isDragging ? 'opacity-40' : ''}`}
    >
      <a
        href={bookmark.url}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        data-dashboard-link=""
        {...openTracking(bookmark.id)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-[0.625rem] px-1.5 py-2 hover:bg-bg"
      >
        <FaviconTile url={bookmark.url} faviconUrl={bookmark.faviconUrl} title={bookmark.title} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-muted">{hostname(bookmark.url)}</span>
        </span>
        {item.color ? (
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${PALETTE_BG[item.color]}`}
          />
        ) : null}
        <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
      </a>
      <LinkMenu
        item={item}
        group={group}
        title={title}
        onEdit={() => {
          onEditLink(item);
        }}
        onMove={() => {
          onMoveLink(item, group);
        }}
      />
    </li>
  );
}

export function GroupCard({
  group,
  filtering = false,
  onAddLink,
  onEdit,
  onEditLink,
  onMoveLink,
}: GroupCardProps) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const items = displayItems(group, i18n.language);
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: `group:${group.id}`,
    data: {
      type: 'group',
      groupId: group.id,
      tabId: group.tabId,
      name: group.name,
    } satisfies DragData,
    disabled: filtering,
  });
  const { setNodeRef: setDropRef, isOver: dropIsOver } = useDroppable({
    id: `group-drop:${group.id}`,
    data: { type: 'group-drop', groupId: group.id, name: group.name } satisfies DragData,
  });

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      className={`rounded-xl border border-border bg-surface px-3.5 pt-[1.125rem] pb-2 ${
        isDragging ? 'opacity-40' : ''
      }`}
    >
      {/* The heading row is the drag handle for the whole group (pointer/touch). */}
      <div
        {...listeners}
        className={`flex touch-manipulation items-center gap-2.5 px-1.5 pb-2.5 ${filtering ? '' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <span
          aria-hidden="true"
          className={`size-2.5 shrink-0 rounded-full ${group.color ? PALETTE_BG[group.color] : 'bg-palette-slate'}`}
        />
        <h2
          id={headingId}
          className="min-w-0 flex-1 truncate font-sans text-[0.9375rem] font-semibold tracking-normal"
        >
          {group.name}
        </h2>
        <span className="text-xs text-muted">
          {t('cockpit.linkCount', { count: group.items.length })}
        </span>
        {/* In the heading (not beside "Add link"), so a narrow group's footer stays one line
            (review 3, N-K8). Keeps pointer and keys to itself: the row is the drag handle. */}
        <button
          type="button"
          aria-label={t('cockpit.editGroupLabel', { name: group.name })}
          title={t('cockpit.edit')}
          onMouseDown={(event) => {
            event.stopPropagation();
          }}
          onTouchStart={(event) => {
            event.stopPropagation();
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
          }}
          onClick={() => {
            onEdit(group);
          }}
          className="-my-2 -mr-2 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-surface-muted hover:text-fg pointer-coarse:size-11"
        >
          <EditIcon />
        </button>
      </div>
      <div
        ref={setDropRef}
        className={`rounded-[0.625rem] ${dropIsOver ? 'bg-bg ring-2 ring-accent' : ''}`}
      >
        <SortableContext
          items={items.map((item) => `item:${item.id}`)}
          strategy={verticalListSortingStrategy}
        >
          {items.length > 0 ? (
            <ul className="flex flex-col gap-0.5">
              {items.map((item) => (
                <SortableLink
                  key={item.id}
                  item={item}
                  group={group}
                  disabled={filtering}
                  onEditLink={onEditLink}
                  onMoveLink={onMoveLink}
                />
              ))}
            </ul>
          ) : (
            <p className="px-1.5 py-1 text-sm text-muted">{t('cockpit.emptyGroup')}</p>
          )}
        </SortableContext>
      </div>
      <div className="pt-1.5">
        <Button
          variant="ghost"
          className="min-h-9 gap-1 px-2.5 py-1 text-xs whitespace-nowrap"
          aria-label={t('cockpit.addLinkLabel', { group: group.name })}
          onClick={() => {
            onAddLink(group);
          }}
        >
          <span aria-hidden="true">+</span>
          {t('cockpit.addLink')}
        </Button>
      </div>
    </section>
  );
}
