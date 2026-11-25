import type { DashboardTab } from '@hort/shared';
import { useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PALETTE_BG } from '../../lib/palette.js';

export const tabButtonId = (tabId: string) => `cockpit-tab-${tabId}`;
export const tabPanelId = (tabId: string) => `cockpit-panel-${tabId}`;

interface TabBarProps {
  tabs: DashboardTab[];
  selectedId: string;
  onSelect: (tabId: string) => void;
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

  return (
    <div
      role="tablist"
      aria-label={t('cockpit.tabsLabel')}
      className="flex flex-wrap gap-1 border-b border-border"
    >
      {tabs.map((tab) => {
        const selected = tab.id === selectedId;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              if (element) refs.current.set(tab.id, element);
              else refs.current.delete(tab.id);
            }}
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
            className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium ${
              selected ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
            }`}
          >
            {tab.color ? (
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-full ${PALETTE_BG[tab.color]}`}
              />
            ) : null}
            {tab.name}
          </button>
        );
      })}
    </div>
  );
}
