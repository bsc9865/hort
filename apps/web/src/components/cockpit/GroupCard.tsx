import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { DashboardGroup, DashboardItem } from '@hort/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { displayItems } from '../../lib/cockpit-order.js';
import { PALETTE_BG, PALETTE_BORDER_TOP } from '../../lib/palette.js';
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
}

/**
 * Pointer/touch drag only (listeners without the keyboard attributes): keeps one tab stop per
 * link. Keyboard users move links through the group dialog instead.
 */
function SortableLink({
  item,
  groupId,
  disabled,
}: {
  item: DashboardItem;
  groupId: string;
  disabled: boolean;
}) {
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
      className={`touch-manipulation ${isDragging ? 'opacity-40' : ''}`}
    >
      <a
        href={bookmark.url}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        data-dashboard-link=""
        {...openTracking(bookmark.id)}
        className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-bg"
      >
        {bookmark.faviconUrl ? (
          <img
            src={bookmark.faviconUrl}
            alt=""
            draggable={false}
            className="h-4 w-4 shrink-0"
            loading="lazy"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-border text-[0.6rem] font-semibold uppercase"
          >
            {hostname(bookmark.url).charAt(0)}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {item.color ? (
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${PALETTE_BG[item.color]}`}
          />
        ) : null}
        <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
      </a>
    </li>
  );
}

export function GroupCard({ group, filtering = false, onAddLink, onEdit }: GroupCardProps) {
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
      className={`rounded-lg border border-border bg-surface ${
        group.color ? `border-t-4 ${PALETTE_BORDER_TOP[group.color]}` : ''
      } ${isDragging ? 'opacity-40' : ''}`}
    >
      {/* The heading is the drag handle for the whole group (pointer/touch). */}
      <h2
        id={headingId}
        {...listeners}
        className={`touch-manipulation px-3 pt-2.5 pb-1 text-sm font-semibold ${filtering ? '' : 'cursor-grab active:cursor-grabbing'}`}
      >
        {group.name}
      </h2>
      <div
        ref={setDropRef}
        className={`mx-1.5 rounded ${dropIsOver ? 'bg-bg ring-2 ring-accent' : ''}`}
      >
        <SortableContext
          items={items.map((item) => `item:${item.id}`)}
          strategy={verticalListSortingStrategy}
        >
          {items.length > 0 ? (
            <ul>
              {items.map((item) => (
                <SortableLink key={item.id} item={item} groupId={group.id} disabled={filtering} />
              ))}
            </ul>
          ) : (
            <p className="px-1.5 py-1 text-sm text-muted">{t('cockpit.emptyGroup')}</p>
          )}
        </SortableContext>
      </div>
      <div className="flex gap-1 px-1.5 py-1.5">
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          aria-label={t('cockpit.addLinkLabel', { group: group.name })}
          onClick={() => {
            onAddLink(group);
          }}
        >
          + {t('cockpit.addLink')}
        </Button>
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          aria-label={t('cockpit.editGroupLabel', { name: group.name })}
          onClick={() => {
            onEdit(group);
          }}
        >
          {t('cockpit.edit')}
        </Button>
      </div>
    </section>
  );
}
