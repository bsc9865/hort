import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import type { CollectionSummary } from '@hort/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { LibraryView } from '../api/bookmarks.js';
import { collectionApi, collectionKeys } from '../api/collections.js';
import {
  dropPlace,
  keyboardPlace,
  placeOf,
  zoneAt,
  type CollectionPlace,
  type DropZone,
} from '../lib/collection-move.js';
import { PALETTE_BG } from '../lib/palette.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';

/** The drop target for the top level (the "All bookmarks" row). */
const ROOT = 'collection-root';

interface CollectionTreeProps {
  collections: CollectionSummary[];
  selectedId: string | undefined;
  view: LibraryView;
  /** A request from the sidebar menu to expand or collapse every collection. */
  command?: { kind: 'expand' | 'collapse'; at: number } | undefined;
}

/** Ids of the collection and all its ancestors. */
function ancestorsOf(collections: CollectionSummary[], id: string | undefined): Set<string> {
  const byId = new Map(collections.map((c) => [c.id, c]));
  const out = new Set<string>();
  let current = id ? byId.get(id) : undefined;
  while (current && !out.has(current.id)) {
    out.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return out;
}

/**
 * Collection navigation: nested lists with expand/collapse buttons and links to the views.
 * Collections can be dragged to another place (upper/lower edge of a row: before/after it,
 * middle: inside it, "All bookmarks": top level) or moved with Alt + arrow keys.
 */
export function CollectionTree({ collections, selectedId, view, command }: CollectionTreeProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const hintId = useId();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Touch: a long press, so scrolling the list still works.
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 6 } }),
  );
  const [dragging, setDragging] = useState<string | null>(null);
  const refocus = useRef<string | null>(null);
  // After the tree has been drawn with the new order (and the parent expanded).
  useEffect(() => {
    if (!refocus.current) return;
    const link = document.querySelector<HTMLElement>(`[data-collection-link="${refocus.current}"]`);
    if (link) {
      link.focus();
      refocus.current = null;
    }
  }, [collections]);
  const [target, setTarget] = useState<{ overId: string; zone: DropZone } | null>(null);

  const move = useMutation({
    mutationFn: ({ id, place }: { id: string; place: CollectionPlace; undo?: CollectionPlace }) =>
      collectionApi.position(id, place.parentId, place.index),
    onSuccess: (list, { id, place, undo }) => {
      queryClient.setQueryData(collectionKeys.all, list.items);
      void queryClient.invalidateQueries({ queryKey: collectionKeys.all });
      if (place.parentId !== null) {
        setExpanded((current) => new Set([...current, place.parentId ?? '']));
      }
      // Keep the keyboard where it was (the row may have moved to another list).
      refocus.current = id;
      const name = collections.find((c) => c.id === id)?.name ?? '';
      if (undo) {
        toast(t('collections.moved', { name }), {
          action: {
            label: t('bookmarks.undo'),
            onClick: () => {
              move.mutate({ id, place: undo });
            },
          },
        });
      }
    },
  });
  const moveTo = (id: string, place: CollectionPlace) => {
    const before = placeOf(collections, id);
    if (!before) return;
    if (before.parentId === place.parentId && before.index === place.index) return;
    move.mutate({ id, place, undo: before });
  };

  const pointerY = (event: DragMoveEvent | DragEndEvent) => {
    const start = event.activatorEvent;
    const y =
      start instanceof MouseEvent
        ? start.clientY
        : start instanceof TouchEvent
          ? (start.touches[0]?.clientY ?? 0)
          : 0;
    return y + event.delta.y;
  };
  const onDragStart = (event: DragStartEvent) => {
    setDragging(String(event.active.id));
  };
  // Where the pointer is now: the row under it and the zone of that row.
  const targetOf = (event: DragMoveEvent | DragEndEvent) => {
    const over = event.over;
    if (!over) return null;
    const overId = String(over.id);
    const zone: DropZone =
      overId === ROOT ? 'inside' : zoneAt(pointerY(event), over.rect.top, over.rect.height);
    return { overId, zone };
  };
  const onDragMove = (event: DragMoveEvent) => {
    const next = targetOf(event);
    setTarget((current) =>
      current?.overId === next?.overId && current?.zone === next?.zone ? current : next,
    );
  };
  const onDragEnd = (event: DragEndEvent) => {
    const id = String(event.active.id);
    // From the drop event itself: the state of the last move may not be rendered yet.
    const drop = targetOf(event);
    setDragging(null);
    setTarget(null);
    if (!drop) return;
    if (drop.overId === ROOT) {
      moveTo(id, { parentId: null, index: collections.filter((c) => c.parentId === null).length });
      return;
    }
    const place = dropPlace(collections, id, drop.overId, drop.zone);
    if (place) moveTo(id, place);
  };
  const onKeyDown = (id: string) => (event: KeyboardEvent) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (
      event.key !== 'ArrowUp' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight'
    ) {
      return;
    }
    event.preventDefault();
    const place = keyboardPlace(collections, id, event.key);
    if (place) moveTo(id, place);
  };
  // What the drop would do, for the row under the pointer (null: not allowed there).
  const markFor = (id: string): DropZone | null => {
    if (!dragging || target?.overId !== id) return null;
    return dropPlace(collections, dragging, id, target.zone) ? target.zone : null;
  };
  const [expanded, setExpanded] = useState<Set<string>>(() => ancestorsOf(collections, selectedId));
  // "Expand all" / "Collapse all" from the sidebar's menu (each request once).
  const [lastCommand, setLastCommand] = useState(command?.at);
  if (command && command.at !== lastCommand) {
    setLastCommand(command.at);
    setExpanded(
      command.kind === 'expand'
        ? new Set(collections.filter((c) => c.parentId !== null).map((c) => c.parentId ?? ''))
        : ancestorsOf(collections, selectedId),
    );
  }
  // Selecting a collection elsewhere (e.g. after creating one) opens its ancestors.
  const [lastSelected, setLastSelected] = useState(selectedId);
  if (lastSelected !== selectedId) {
    setLastSelected(selectedId);
    setExpanded((current) => new Set([...current, ...ancestorsOf(collections, selectedId)]));
  }

  const children = new Map<string | null, CollectionSummary[]>();
  for (const c of collections) {
    const list = children.get(c.parentId) ?? [];
    list.push(c);
    children.set(c.parentId, list);
  }
  const viewSearch = view === 'library' ? {} : { view };

  // Bookmarks in a collection including its sub-collections, like the filtered list shows them.
  const totals = new Map<string, number>();
  const totalOf = (id: string, count: number, seen = new Set<string>()): number => {
    const cached = totals.get(id);
    if (cached !== undefined) return cached;
    seen.add(id);
    // Matches of a smart list are not inside its parent (ADR 0044).
    const sum = (children.get(id) ?? [])
      .filter((child) => !seen.has(child.id) && child.smartQuery === null)
      .reduce((acc, child) => acc + totalOf(child.id, child.bookmarkCount, seen), count);
    totals.set(id, sum);
    return sum;
  };
  for (const c of collections) totalOf(c.id, c.bookmarkCount);

  const renderLevel = (parentId: string | null) => (
    <ul className={parentId ? 'ml-4 border-l border-border pl-1' : ''}>
      {(children.get(parentId) ?? []).map((c) => {
        const hasChildren = (children.get(c.id)?.length ?? 0) > 0;
        const open = expanded.has(c.id);
        return (
          <li key={c.id}>
            <TreeRow id={c.id} mark={markFor(c.id)} dragging={dragging === c.id}>
              {hasChildren ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-label={
                    open
                      ? t('collections.collapse', { name: c.name })
                      : t('collections.expand', { name: c.name })
                  }
                  onClick={() => {
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (next.has(c.id)) next.delete(c.id);
                      else next.add(c.id);
                      return next;
                    });
                  }}
                  // Fingers need a bigger target (WCAG 2.5.8); the mouse keeps the compact one.
                  className="flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-bg pointer-coarse:size-11 pointer-coarse:text-lg"
                >
                  <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                </button>
              ) : (
                <span className="w-6 shrink-0 pointer-coarse:w-11" />
              )}
              <Link
                to="/library"
                // A smart list is a search; catalog and trash are part of what it asks for.
                search={
                  c.smartQuery === null ? { ...viewSearch, collection: c.id } : { collection: c.id }
                }
                aria-current={c.id === selectedId ? 'page' : undefined}
                aria-describedby={hintId}
                data-collection-link={c.id}
                // The row is dragged, not the link (a link would start the browser's own drag).
                draggable={false}
                onKeyDown={onKeyDown(c.id)}
                className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-[0.625rem] px-3 text-sm text-fg-secondary hover:bg-surface-muted aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent-ink"
              >
                {c.color ? (
                  <span
                    aria-hidden="true"
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${PALETTE_BG[c.color]}`}
                  />
                ) : null}
                {c.smartQuery !== null ? (
                  <span aria-hidden="true" className="shrink-0 text-xs text-muted">
                    ⌕
                  </span>
                ) : null}
                {c.icon ? (
                  <span aria-hidden="true" className="shrink-0 text-base leading-none">
                    {c.icon}
                  </span>
                ) : null}
                <span className="truncate">{c.name}</span>
                {c.smartQuery !== null ? (
                  <span className="sr-only">{t('smartLists.badge')}</span>
                ) : null}
                <span className="ml-auto text-xs text-muted">
                  <span aria-hidden="true">{totals.get(c.id) ?? c.bookmarkCount}</span>
                  <span className="sr-only">
                    {t('collections.count', { count: totals.get(c.id) ?? c.bookmarkCount })}
                  </span>
                </span>
              </Link>
            </TreeRow>
            {hasChildren && open ? renderLevel(c.id) : null}
          </li>
        );
      })}
    </ul>
  );

  const dragged = dragging ? collections.find((c) => c.id === dragging) : undefined;
  return (
    <DndContext
      sensors={sensors}
      // The row under the pointer, matching how the drop zone is worked out.
      collisionDetection={pointerWithin}
      // Scroll the collection list itself near its edges, never the page: the sidebar stays in
      // place while the page moves, so the pointer would end up on another row.
      autoScroll={{
        canScroll: (element) =>
          element !== document.scrollingElement &&
          element !== document.documentElement &&
          element !== document.body,
      }}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setDragging(null);
        setTarget(null);
      }}
      // The tree announces moves itself (toast); dnd-kit's own texts would be English.
      accessibility={{
        screenReaderInstructions: { draggable: '' },
        announcements: {
          onDragStart: () => undefined,
          onDragMove: () => undefined,
          onDragOver: () => undefined,
          onDragEnd: () => undefined,
          onDragCancel: () => undefined,
        },
      }}
    >
      <nav aria-label={t('collections.treeLabel')} className="flex flex-col gap-1">
        <p id={hintId} className="sr-only">
          {t('collections.moveHint')}
        </p>
        <ErrorAlert error={move.error} />
        <RootDrop active={dragging !== null && target?.overId === ROOT}>
          <Link
            to="/library"
            search={{ ...viewSearch, collection: undefined }}
            // Active only without ?collection= (an empty search would match every collection).
            activeOptions={{ includeSearch: true, explicitUndefined: true }}
            className="flex min-h-10 items-center rounded-[0.625rem] px-3 text-sm text-fg-secondary hover:bg-surface-muted aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent-ink"
          >
            {dragging ? t('collections.dropTopLevel') : t('collections.all')}
          </Link>
        </RootDrop>
        {collections.length === 0 ? (
          <p className="px-1.5 text-sm text-muted">{t('collections.none')}</p>
        ) : (
          renderLevel(null)
        )}
      </nav>
      <DragOverlay dropAnimation={null}>
        {dragged ? (
          <div className="rounded-[0.625rem] border border-border bg-surface px-3 py-2 text-sm font-medium shadow-lg">
            {dragged.icon ? `${dragged.icon} ` : ''}
            {dragged.name}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/** One row of the tree: draggable, and a drop target with a mark for where it would land. */
function TreeRow({
  id,
  mark,
  dragging,
  children,
}: {
  id: string;
  mark: DropZone | null;
  dragging: boolean;
  children: ReactNode;
}) {
  const { setNodeRef: setDragRef, listeners } = useDraggable({ id });
  const { setNodeRef: setDropRef } = useDroppable({ id });
  const markClass =
    mark === 'before'
      ? 'shadow-[inset_0_2px_0_var(--color-accent)]'
      : mark === 'after'
        ? 'shadow-[inset_0_-2px_0_var(--color-accent)]'
        : mark === 'inside'
          ? 'rounded-[0.625rem] bg-accent-soft ring-2 ring-accent'
          : '';
  return (
    <div
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      // Mouse and touch sensors only, so these are pointer listeners; keyboard moves go
      // through Alt + arrows on the link instead (one tab stop per row).
      {...listeners}
      className={`flex items-center gap-1 ${markClass} ${dragging ? 'opacity-40' : ''}`}
    >
      {children}
    </div>
  );
}

/** "All bookmarks": dropping a collection here puts it on the top level. */
function RootDrop({ active, children }: { active: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: ROOT });
  return (
    <div
      ref={setNodeRef}
      className={active ? 'rounded-[0.625rem] bg-accent-soft ring-2 ring-accent' : ''}
    >
      {children}
    </div>
  );
}
