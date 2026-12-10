import {
  columnsOf,
  displayItems,
  filterGroups,
  filterWords,
  matchCounts,
  type Dashboard,
  type DashboardGroup,
  type DashboardItem,
} from '@hort/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { HortClient } from '../lib/client.js';
import type { CockpitCache } from '../lib/cockpit-cache.js';
import { GRID_COLUMNS, PALETTE_BG, PALETTE_BORDER_TOP } from '../lib/palette.js';
import type { Connection } from '../lib/settings.js';
import { ErrorMessage } from './ErrorMessage.js';

/** Everything the new-tab page needs from the browser; injected for tests. */
export interface NewTabDeps {
  loadConnection: () => Promise<Connection | null>;
  createClient: (connection: Connection) => HortClient;
  loadCache: (serverUrl: string) => Promise<CockpitCache | null>;
  saveCache: (serverUrl: string, dashboard: Dashboard) => Promise<void>;
  loadFavicons: () => Promise<Record<string, string>>;
  saveFavicons: (favicons: Record<string, string>) => Promise<void>;
  loadSelectedTab: () => Promise<string | null>;
  saveSelectedTab: (tabId: string) => Promise<void>;
  openOptions: () => void;
}

type State =
  | { kind: 'loading' }
  | { kind: 'notConnected' }
  | { kind: 'failed'; error: unknown }
  | {
      kind: 'ready';
      connection: Connection;
      dashboard: Dashboard;
      /** Set when the server could not be reached and the cache is shown. */
      staleSince: string | null;
    };

/** Favicons fetched at the same time. */
const FAVICON_CONCURRENCY = 6;

/** The site's own initial, not a subdomain's (dict.leo.org → L), like the web app. */
function siteLetter(url: string): string {
  const parts = hostOf(url).split('.');
  const tld = parts.at(-1) ?? '';
  const second = parts.at(-2) ?? '';
  const name =
    parts.length < 2
      ? parts[0]
      : parts.length >= 3 && tld.length === 2 && second.length <= 3
        ? parts.at(-3)
        : second;
  return (name ?? '').charAt(0).toUpperCase() || '?';
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    // Stored URLs are validated; show the raw string otherwise.
    return url;
  }
}

/**
 * The cockpit as the browser's new-tab page (ADR 0031): read-only, from the last cached copy at
 * once, refreshed from the server in the background. Links open in the same tab.
 */
export function NewTab({ deps }: { deps: NewTabDeps }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [favicons, setFavicons] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    document.title = t('extension.newTabTitle');
  }, [t]);

  useEffect(() => {
    let active = true;
    // A function, so TypeScript does not narrow `active` across the awaits below.
    const alive = () => active;
    const run = async () => {
      const connection = await deps.loadConnection();
      if (!alive()) return;
      if (!connection) {
        setState({ kind: 'notConnected' });
        return;
      }
      const [cache, storedFavicons, storedTab] = await Promise.all([
        deps.loadCache(connection.serverUrl),
        deps.loadFavicons(),
        deps.loadSelectedTab(),
      ]);
      if (!alive()) return;
      setFavicons(storedFavicons);
      setSelected(storedTab);
      if (cache) {
        setState({ kind: 'ready', connection, dashboard: cache.dashboard, staleSince: null });
      }
      const client = deps.createClient(connection);
      let dashboard: Dashboard;
      try {
        dashboard = await client.dashboard();
      } catch (error) {
        if (!alive()) return;
        setState(
          cache
            ? { kind: 'ready', connection, dashboard: cache.dashboard, staleSince: cache.savedAt }
            : { kind: 'failed', error },
        );
        return;
      }
      if (!alive()) return;
      setState({ kind: 'ready', connection, dashboard, staleSince: null });
      await deps.saveCache(connection.serverUrl, dashboard);

      // Favicons need the token; fetch the missing ones and keep them for next time.
      const missing = [
        ...new Set(
          dashboard.tabs
            .flatMap((tab) => tab.groups.flatMap((group) => group.items))
            .map((item) => item.bookmark.faviconUrl)
            .filter((url): url is string => url !== null && !(url in storedFavicons)),
        ),
      ];
      if (missing.length === 0) return;
      const next = { ...storedFavicons };
      for (let index = 0; index < missing.length; index += FAVICON_CONCURRENCY) {
        const part = missing.slice(index, index + FAVICON_CONCURRENCY);
        const loaded = await Promise.all(part.map((path) => client.assetDataUrl(path)));
        part.forEach((path, n) => {
          const data = loaded[n];
          if (data) next[path] = data;
        });
        if (!alive()) return;
        setFavicons({ ...next });
      }
      await deps.saveFavicons(next);
    };
    run().catch((error: unknown) => {
      if (active) setState({ kind: 'failed', error });
    });
    return () => {
      active = false;
    };
  }, [deps]);

  return (
    <main id="main" className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-4 p-6">
      <h1 className="sr-only">{t('extension.newTabTitle')}</h1>
      {state.kind === 'loading' ? (
        <p role="status" className="text-sm text-muted">
          {t('extension.loading')}
        </p>
      ) : null}
      {state.kind === 'notConnected' ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
          <p>{t('extension.newTabNotConnected')}</p>
          <button
            type="button"
            onClick={deps.openOptions}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface"
          >
            {t('extension.openSettings')}
          </button>
        </div>
      ) : null}
      {state.kind === 'failed' ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorMessage error={state.error} />
          <button
            type="button"
            onClick={deps.openOptions}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface"
          >
            {t('extension.openSettings')}
          </button>
        </div>
      ) : null}
      {state.kind === 'ready' ? (
        <Board
          dashboard={state.dashboard}
          serverUrl={state.connection.serverUrl}
          staleSince={state.staleSince}
          favicons={favicons}
          selectedId={selected}
          onSelect={(tabId) => {
            setSelected(tabId);
            void deps.saveSelectedTab(tabId);
          }}
          onOpen={(bookmarkId) => {
            // Usage tracking (ADR 0049) is best effort, also offline.
            deps
              .createClient(state.connection)
              .recordOpen(bookmarkId)
              .catch((error: unknown) => {
                console.warn('Could not count the opening', error);
              });
          }}
        />
      ) : null}
    </main>
  );
}

function Board({
  dashboard,
  serverUrl,
  staleSince,
  favicons,
  selectedId,
  onSelect,
  onOpen,
}: {
  dashboard: Dashboard;
  serverUrl: string;
  staleSince: string | null;
  favicons: Record<string, string>;
  selectedId: string | null;
  onSelect: (tabId: string) => void;
  onOpen: (bookmarkId: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [filter, setFilter] = useState('');
  const filterRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const { tabs } = dashboard;
  const tab = tabs.find((candidate) => candidate.id === selectedId) ?? tabs[0];
  const words = filterWords(filter);
  const counts = words.length > 0 ? matchCounts(tabs, words) : null;
  const shown = tab ? { ...tab, groups: filterGroups(tab.groups, words) } : null;

  // F focuses the filter (not while typing somewhere else).
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'f' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
        return;
      event.preventDefault();
      filterRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = tabs.findIndex((candidate) => candidate.id === tab?.id);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next];
    if (!target) return;
    onSelect(target.id);
    tabRefs.current.get(target.id)?.focus();
  };

  const firstLink = (): DashboardItem | undefined =>
    shown
      ? columnsOf(shown)
          .flat()
          .flatMap((group) => displayItems(group, i18n.language))[0]
      : undefined;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`${id}-filter`} className="sr-only">
          {t('cockpit.filterLabel')}
        </label>
        <input
          ref={filterRef}
          id={`${id}-filter`}
          type="search"
          value={filter}
          placeholder={t('cockpit.filterPlaceholder')}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setFilter(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && filter !== '') {
              event.preventDefault();
              setFilter('');
            } else if (event.key === 'Enter') {
              const first = firstLink();
              if (first) window.location.assign(first.bookmark.url);
            }
          }}
          className="w-full max-w-sm rounded-md border border-border bg-surface px-3 py-2 text-sm"
        />
        <p id={`${id}-hint`} className="sr-only">
          {t('cockpit.filterHint')}
        </p>
        <a
          href={`${serverUrl}/${tab ? `?tab=${encodeURIComponent(tab.id)}` : ''}`}
          className="ml-auto text-sm text-muted underline hover:text-fg"
        >
          {t('extension.newTabEdit')}
        </a>
      </div>
      {staleSince ? (
        <p role="status" className="text-sm text-muted">
          {t('extension.newTabOffline', {
            date: new Intl.DateTimeFormat(i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(staleSince)),
          })}
        </p>
      ) : null}
      {tabs.length === 0 || !tab || !shown ? (
        <p className="py-16 text-center text-muted">{t('extension.newTabEmpty')}</p>
      ) : (
        <>
          <div
            role="tablist"
            aria-label={t('extension.newTabTabs')}
            className="flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:thin]"
          >
            {tabs.map((candidate) => {
              const isSelected = candidate.id === tab.id;
              const matches = counts?.get(candidate.id);
              return (
                <button
                  key={candidate.id}
                  ref={(element) => {
                    if (element) tabRefs.current.set(candidate.id, element);
                    else tabRefs.current.delete(candidate.id);
                  }}
                  type="button"
                  role="tab"
                  id={`${id}-tab-${candidate.id}`}
                  aria-selected={isSelected}
                  aria-controls={`${id}-panel`}
                  tabIndex={isSelected ? 0 : -1}
                  onKeyDown={onTabKeyDown}
                  onClick={() => {
                    onSelect(candidate.id);
                  }}
                  className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap ${
                    isSelected
                      ? 'border-accent text-fg'
                      : 'border-transparent text-muted hover:text-fg'
                  }`}
                >
                  {candidate.color ? (
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 rounded-full ${PALETTE_BG[candidate.color]}`}
                    />
                  ) : null}
                  {candidate.name}
                  {matches === undefined ? null : (
                    <>
                      <span aria-hidden="true" className="rounded-full bg-surface px-1.5 text-xs">
                        {matches}
                      </span>
                      <span className="sr-only">
                        , {t('cockpit.tabMatches', { count: matches })}
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab.id}`}>
            {shown.groups.length === 0 ? (
              <p className="py-8 text-center text-muted">
                {words.length > 0
                  ? t('cockpit.filterNoneAnywhere', { q: filter.trim() })
                  : t('cockpit.emptyTab')}
              </p>
            ) : (
              <div className={`grid gap-4 ${GRID_COLUMNS[tab.columns] ?? GRID_COLUMNS[3] ?? ''}`}>
                {columnsOf(shown).map((groups, index) => (
                  <div key={`column-${String(index)}`} className="flex flex-col gap-4">
                    {groups.map((group) => (
                      <Group key={group.id} group={group} favicons={favicons} onOpen={onOpen} />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

function Group({
  group,
  favicons,
  onOpen,
}: {
  group: DashboardGroup;
  favicons: Record<string, string>;
  onOpen: (bookmarkId: string) => void;
}) {
  const { i18n } = useTranslation();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-lg border border-border bg-surface ${
        group.color ? `border-t-4 ${PALETTE_BORDER_TOP[group.color]}` : ''
      }`}
    >
      <h2 id={headingId} className="px-3 pt-2.5 pb-1 text-sm font-semibold">
        {group.name}
      </h2>
      <ul className="px-1.5 pb-1.5">
        {displayItems(group, i18n.language).map((item) => {
          const icon = item.bookmark.faviconUrl ? favicons[item.bookmark.faviconUrl] : undefined;
          return (
            <li key={item.id}>
              <a
                href={item.bookmark.url}
                onClick={() => {
                  onOpen(item.bookmark.id);
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) onOpen(item.bookmark.id);
                }}
                className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-bg"
              >
                {icon ? (
                  <img src={icon} alt="" className="h-4 w-4 shrink-0" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-border text-[0.6rem] font-semibold uppercase"
                  >
                    {siteLetter(item.bookmark.url)}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">
                  {item.bookmark.title || hostOf(item.bookmark.url)}
                </span>
                {item.color ? (
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${PALETTE_BG[item.color]}`}
                  />
                ) : null}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
