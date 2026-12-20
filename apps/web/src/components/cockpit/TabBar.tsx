import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { DashboardTab } from '@hort/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useFloating } from '../../lib/use-floating.js';
import { useTranslation } from 'react-i18next';
import { fold } from '../../lib/fuzzy.js';
import { PALETTE_BG } from '../../lib/palette.js';
import type { DragData } from './GroupCard.js';

export const tabButtonId = (tabId: string) => `cockpit-tab-${tabId}`;
export const tabPanelId = (tabId: string) => `cockpit-panel-${tabId}`;

interface TabBarProps {
  tabs: DashboardTab[];
  selectedId: string;
  onSelect: (tabId: string) => void;
  /** Matching links per tab while the quick filter is active. */
  matchCounts?: Map<string, number> | undefined;
}

interface TabButtonProps {
  tab: DashboardTab;
  selected: boolean;
  matches: number | undefined;
  onSelect: (tabId: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  registerRef: (tabId: string, element: HTMLButtonElement | null) => void;
}

/** A tab button that can be dragged (reorder) and is a drop target for links. */
function TabButton({ tab, selected, matches, onSelect, onKeyDown, registerRef }: TabButtonProps) {
  const { t } = useTranslation();
  const { setNodeRef, listeners, transform, transition, isDragging, isOver, active } = useSortable({
    id: `tab:${tab.id}`,
    data: { type: 'tab', tabId: tab.id, name: tab.name } satisfies DragData,
  });
  const linkOver = isOver && (active?.data.current as DragData | undefined)?.type === 'item';
  return (
    <button
      ref={(element) => {
        setNodeRef(element);
        registerRef(tab.id, element);
      }}
      {...listeners}
      type="button"
      role="tab"
      id={tabButtonId(tab.id)}
      aria-selected={selected}
      aria-controls={tabPanelId(tab.id)}
      tabIndex={selected ? 0 : -1}
      onKeyDown={onKeyDown}
      onClick={() => {
        onSelect(tab.id);
      }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex min-h-10 shrink-0 touch-manipulation items-center gap-2 rounded-[0.625rem] px-4 text-sm whitespace-nowrap ${
        selected ? 'bg-surface font-semibold text-fg shadow-sm' : 'text-fg-secondary hover:text-fg'
      } ${isDragging ? 'opacity-40' : ''} ${linkOver ? 'ring-2 ring-accent' : ''}`}
    >
      {tab.color ? (
        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${PALETTE_BG[tab.color]}`} />
      ) : null}
      {tab.name}
      {matches === undefined ? null : (
        <>
          <span
            aria-hidden="true"
            className="rounded-full bg-bg px-1.5 text-xs text-fg tabular-nums"
          >
            {matches}
          </span>
          <span className="sr-only">, {t('cockpit.tabMatches', { count: matches })}</span>
        </>
      )}
    </button>
  );
}

/** Menu with every tab (searchable), shown when the tabs do not fit in one row. */
function AllTabsMenu({
  tabs,
  selectedId,
  onSelect,
}: {
  tabs: DashboardTab[];
  selectedId: string;
  onSelect: (tabId: string) => void;
}) {
  const { t } = useTranslation();
  const panelId = useId();
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const shown = tabs.filter((tab) => fold(tab.name).includes(fold(query.trim())));
  useFloating(open, buttonRef, panelRef, { contentKey: shown.length });

  // Close on a click outside, and on Escape without closing a surrounding dialog (native
  // listeners: dismissal, not an interaction with one element).
  useEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      setQuery('');
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    root?.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      root?.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    setQuery('');
    if (refocus) buttonRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (open) close(false);
          else setOpen(true);
        }}
        className="flex items-center gap-1 rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap text-muted hover:bg-surface hover:text-fg"
      >
        {t('cockpit.allTabs', { count: tabs.length })}
        <span aria-hidden="true">▾</span>
      </button>
      <div
        ref={panelRef}
        id={panelId}
        hidden={!open}
        className="absolute top-full right-0 z-30 mt-1 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-lg border border-border bg-surface p-2 shadow-lg"
      >
        {open ? (
          <>
            <label htmlFor={inputId} className="sr-only">
              {t('cockpit.allTabsFilter')}
            </label>
            <input
              id={inputId}
              type="search"
              // The menu was opened on purpose; typing right away narrows the list.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              placeholder={t('cockpit.allTabsFilter')}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                const first = shown[0];
                if (event.key === 'Enter' && first) {
                  event.preventDefault();
                  onSelect(first.id);
                  close(false);
                }
              }}
              className="rounded-md border border-border bg-bg px-2 py-1.5 text-sm"
            />
            <ul aria-label={t('cockpit.allTabsLabel')} className="max-h-72 overflow-y-auto">
              {shown.map((tab) => (
                <li key={tab.id}>
                  <button
                    type="button"
                    aria-current={tab.id === selectedId ? 'true' : undefined}
                    onClick={() => {
                      onSelect(tab.id);
                      close(false);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-bg aria-[current=true]:font-semibold"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${tab.color ? PALETTE_BG[tab.color] : 'bg-border'}`}
                    />
                    <span className="truncate">{tab.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            {shown.length === 0 ? (
              <p className="px-2 py-1 text-sm text-muted">{t('cockpit.noTabs')}</p>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * WAI-ARIA tabs pattern: one tab stop, arrow keys / Home / End move between tabs and
 * activate them (automatic activation – switching tabs is cheap). The tabs stay in one row and
 * scroll sideways; when they overflow, "All tabs" lists them all (ADR 0030).
 */
export function TabBar({ tabs, selectedId, onSelect, matchCounts }: TabBarProps) {
  const { t } = useTranslation();
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  // More tabs to the right: a soft fade shows the bar goes on (phones cut tabs off otherwise).
  const [atEnd, setAtEnd] = useState(true);
  const updateEnd = () => {
    const scroller = scrollerRef.current;
    if (scroller) setAtEnd(scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 2);
  };

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      setOverflowing(scroller.scrollWidth > scroller.clientWidth + 1);
      setAtEnd(scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 2);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    for (const element of refs.current.values()) observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [tabs]);

  // Keep the selected tab visible (also after choosing it in the menu).
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- jsdom (tests) has no scrollIntoView
    refs.current.get(selectedId)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selectedId]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const index = tabs.findIndex((tab) => tab.id === selectedId);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const tab = tabs[next];
    if (!tab) return;
    onSelect(tab.id);
    refs.current.get(tab.id)?.focus();
  }

  const registerRef = (tabId: string, element: HTMLButtonElement | null) => {
    if (element) refs.current.set(tabId, element);
    else refs.current.delete(tabId);
  };

  return (
    <div className="mb-5 flex w-fit max-w-full items-center gap-1.5 rounded-[0.875rem] bg-surface-muted p-1.5">
      <SortableContext
        items={tabs.map((tab) => `tab:${tab.id}`)}
        strategy={horizontalListSortingStrategy}
      >
        <div
          ref={scrollerRef}
          role="tablist"
          aria-label={t('cockpit.tabsLabel')}
          onScroll={updateEnd}
          className={`flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:thin] ${
            atEnd ? '' : '[mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)]'
          }`}
        >
          {tabs.map((tab) => (
            <TabButton
              key={tab.id}
              tab={tab}
              selected={tab.id === selectedId}
              matches={matchCounts?.get(tab.id)}
              onSelect={onSelect}
              onKeyDown={onKeyDown}
              registerRef={registerRef}
            />
          ))}
        </div>
      </SortableContext>
      {overflowing ? (
        <AllTabsMenu
          tabs={tabs}
          selectedId={selectedId}
          onSelect={(tabId) => {
            onSelect(tabId);
            // Focus the chosen tab once it is rendered as selected.
            requestAnimationFrame(() => refs.current.get(tabId)?.focus());
          }}
        />
      ) : null}
    </div>
  );
}
