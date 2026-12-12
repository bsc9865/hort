import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CollectionMembers } from './CollectionMembers.js';
import { ShareManager } from './ShareManager.js';

type ShareTab = 'people' | 'link';
const TABS: ShareTab[] = ['people', 'link'];

/**
 * "Share" for a collection, both ways in one place (review 3, N-M4): with accounts on this server
 * (roles, ADR 0043) or as a public read-only link (ADR 0022). WAI-ARIA tabs: arrow keys, Home
 * and End switch between them.
 */
export function CollectionShareTabs({
  collectionId,
  path,
}: {
  collectionId: string;
  path: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [tab, setTab] = useState<ShareTab>('people');
  const refs = useRef<Partial<Record<ShareTab, HTMLButtonElement | null>>>({});
  const choose = (next: ShareTab) => {
    setTab(next);
    refs.current[next]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const index = TABS.indexOf(tab);
    const next =
      event.key === 'ArrowRight'
        ? TABS[(index + 1) % TABS.length]
        : event.key === 'ArrowLeft'
          ? TABS[(index + TABS.length - 1) % TABS.length]
          : event.key === 'Home'
            ? TABS[0]
            : event.key === 'End'
              ? TABS[TABS.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    choose(next);
  };
  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label={t('shares.tabsLabel')}
        className="inline-flex gap-1 self-start rounded-md bg-surface-muted p-1"
      >
        {TABS.map((value) => (
          <button
            key={value}
            ref={(node) => {
              refs.current[value] = node;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${value}`}
            aria-selected={tab === value}
            aria-controls={`${id}-panel-${value}`}
            tabIndex={tab === value ? 0 : -1}
            onKeyDown={onKeyDown}
            onClick={() => {
              setTab(value);
            }}
            className="min-h-9 rounded-[0.625rem] px-3 text-sm text-fg-secondary hover:text-fg aria-selected:bg-surface aria-selected:font-semibold aria-selected:text-fg aria-selected:shadow-sm"
          >
            {value === 'people' ? t('shares.tabPeople') : t('shares.tabLink')}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel-${tab}`}
        aria-labelledby={`${id}-tab-${tab}`}
        className="flex flex-col gap-3"
      >
        {tab === 'people' ? (
          <CollectionMembers collectionId={collectionId} name={path} />
        ) : (
          <ShareManager kind="collection" targetId={collectionId} targetName={path} />
        )}
      </div>
    </div>
  );
}
