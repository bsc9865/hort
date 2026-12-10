import type { CollectionSummary } from '@hort/shared';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LibraryView } from '../api/bookmarks.js';
import { PALETTE_BG } from '../lib/palette.js';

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

/** Collection navigation: nested lists with expand/collapse buttons and links to the views. */
export function CollectionTree({ collections, selectedId, view, command }: CollectionTreeProps) {
  const { t } = useTranslation();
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
            <div className="flex items-center gap-1">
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
            </div>
            {hasChildren && open ? renderLevel(c.id) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav aria-label={t('collections.treeLabel')} className="flex flex-col gap-1">
      <Link
        to="/library"
        search={{ ...viewSearch, collection: undefined }}
        // Active only without ?collection= (an empty search would match every collection).
        activeOptions={{ includeSearch: true, explicitUndefined: true }}
        className="flex min-h-10 items-center rounded-[0.625rem] px-3 text-sm text-fg-secondary hover:bg-surface-muted aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent-ink"
      >
        {t('collections.all')}
      </Link>
      {collections.length === 0 ? (
        <p className="px-1.5 text-sm text-muted">{t('collections.none')}</p>
      ) : (
        renderLevel(null)
      )}
    </nav>
  );
}
