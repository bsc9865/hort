import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { DashboardTab } from '@hort/shared';
import { useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PALETTE_BG } from '../../lib/palette.js';
import type { DragData } from './GroupCard.js';

export const tabButtonId = (tabId: string) => `cockpit-tab-${tabId}`;
export const tabPanelId = (tabId: string) => `cockpit-panel-${tabId}`;

interface TabBarProps {
  tabs: DashboardTab[];
  selectedId: string;
  onSelect: (tabId: string) => void;
}

interface TabButtonProps {
  tab: DashboardTab;
  selected: boolean;
  onSelect: (tabId: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  registerRef: (tabId: string, element: HTMLButtonElement | null) => void;
}

/** A tab button that can be dragged (reorder) and is a drop target for links. */
function TabButton({ tab, selected, onSelect, onKeyDown, registerRef }: TabButtonProps) {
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
      className={`-mb-px flex touch-manipulation items-center gap-2 rounded-t border-b-2 px-3 py-2 text-sm font-medium ${
        selected ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
      } ${isDragging ? 'opacity-40' : ''} ${linkOver ? 'bg-surface ring-2 ring-accent' : ''}`}
    >
      {tab.color ? (
        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${PALETTE_BG[tab.color]}`} />
      ) : null}
      {tab.name}
    </button>
  );
}

/**
 * WAI-ARIA tabs pattern: one tab stop, arrow keys / Home / End move between tabs and
 * activate them (automatic activation – switching tabs is cheap).
 */
export function TabBar({ tabs, selectedId, onSelect }: TabBarProps) {
  const { t } = useTranslation();
  const refs = useRef(new Map<string, HTMLButtonElement>());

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
    <SortableContext
      items={tabs.map((tab) => `tab:${tab.id}`)}
      strategy={horizontalListSortingStrategy}
    >
      <div
        role="tablist"
        aria-label={t('cockpit.tabsLabel')}
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {tabs.map((tab) => (
          <TabButton
            key={tab.id}
            tab={tab}
            selected={tab.id === selectedId}
            onSelect={onSelect}
            onKeyDown={onKeyDown}
            registerRef={registerRef}
          />
        ))}
      </div>
    </SortableContext>
  );
}
