import type { Bookmark } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { meQuery } from '../api/auth.js';
import { api, unwrap } from '../api/client.js';
import { dashboardQuery } from '../api/dashboard.js';
import { desktop, isDesktop } from '../lib/desktop.js';
import { fuzzyScore } from '../lib/fuzzy.js';
import { recordOpen } from '../lib/opens.js';
import { hostname } from '../lib/url.js';
import { useDebounced } from '../lib/use-debounced.js';

const LIMIT = 8;

/**
 * The desktop app's quick-find window (ADR 0083), opened by the global hotkey: cockpit links
 * right away, the library's search as you type; Enter opens the link in the browser.
 */
export const Route = createFileRoute('/quick')({
  beforeLoad: () => {
    if (!isDesktop) throw redirect({ to: '/' });
  },
  component: QuickFind,
});

interface Hit {
  id: string;
  url: string;
  title: string;
}

function QuickFind() {
  const { t } = useTranslation();
  const id = useId();
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const me = useQuery(meQuery);
  const signedIn = Boolean(me.data);
  const dashboard = useQuery({ ...dashboardQuery, enabled: signedIn });
  const search = useDebounced(query.trim(), 150);
  const found = useQuery({
    queryKey: ['quick-find', search],
    queryFn: async ({ signal }): Promise<Bookmark[]> =>
      (
        await unwrap(
          api.GET('/bookmarks', { params: { query: { q: search, limit: LIMIT } }, signal }),
        )
      ).items,
    enabled: signedIn && search.length >= 2,
    placeholderData: (previous) => previous,
    staleTime: 30 * 1000,
  });

  // Each time the hotkey shows the window: start over with an empty box.
  useEffect(() => {
    const reset = () => {
      setQuery('');
      setActive(0);
      inputRef.current?.focus();
    };
    let stop: (() => void) | undefined;
    void desktop.listen('hort://quick-shown', reset).then((unlisten) => {
      stop = unlisten;
    });
    window.addEventListener('focus', reset);
    return () => {
      stop?.();
      window.removeEventListener('focus', reset);
    };
  }, []);

  const cockpit: Hit[] = (dashboard.data?.tabs ?? []).flatMap((tab) =>
    tab.groups.flatMap((group) => group.items.map((item) => item.bookmark)),
  );
  const cockpitHits = cockpit
    .map((hit) => ({ hit, score: fuzzyScore(query, hit.title, hit.url) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.hit);
  const searchHits: Hit[] = search.length >= 2 ? (found.data ?? []) : [];
  const seen = new Set<string>();
  const hits = [...cockpitHits.slice(0, query.trim() ? 3 : LIMIT), ...searchHits]
    .filter((hit) => !seen.has(hit.id) && seen.add(hit.id))
    .slice(0, LIMIT);
  const current = Math.min(active, Math.max(hits.length - 1, 0));

  const close = () => {
    void desktop.hideQuick();
  };
  const open = (hit: Hit) => {
    recordOpen(hit.id);
    void desktop.openExternal(hit.url);
    close();
  };
  const showInLibrary = () => {
    const q = query.trim();
    void desktop.showInMain(q ? `/library?${new URLSearchParams({ q }).toString()}` : '/library');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current + 1) % Math.max(hits.length, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current - 1 + hits.length) % Math.max(hits.length, 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const hit = hits[current];
      if (event.altKey || !hit) showInLibrary();
      else open(hit);
    }
  };

  if (me.isSuccess && !signedIn) {
    return (
      <main id="main" className="flex h-screen flex-col items-center justify-center gap-4 p-6">
        <p>{t('desktop.quick.signedOut')}</p>
        <button
          type="button"
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg"
          onClick={() => {
            void desktop.showInMain('/login');
          }}
        >
          {t('desktop.quick.signIn')}
        </button>
      </main>
    );
  }

  return (
    <main id="main" className="flex h-screen flex-col overflow-hidden border border-border bg-bg">
      <h1 className="sr-only">{t('desktop.quick.title')}</h1>
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={listId}
        aria-activedescendant={hits[current] ? `${id}-${hits[current].id}` : undefined}
        aria-label={t('desktop.quick.label')}
        placeholder={t('desktop.quick.placeholder')}
        className="w-full border-b border-border bg-surface px-4 py-4 text-lg outline-none"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        // eslint-disable-next-line jsx-a11y/no-autofocus -- the window exists only for this box
        autoFocus
      />
      <div
        id={listId}
        role="listbox"
        aria-label={t('desktop.quick.results')}
        className="flex-1 overflow-y-auto p-2"
      >
        {hits.map((hit, index) => (
          // Keyboard use goes through the input (aria-activedescendant); the mouse is extra.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <div
            key={hit.id}
            id={`${id}-${hit.id}`}
            role="option"
            tabIndex={-1}
            aria-selected={index === current}
            className="flex cursor-pointer flex-col rounded-md px-3 py-2 aria-selected:bg-accent aria-selected:text-accent-fg"
            onMouseMove={() => {
              setActive(index);
            }}
            onClick={() => {
              open(hit);
            }}
          >
            <span className="truncate font-medium">{hit.title || hit.url}</span>
            <span className="truncate text-sm text-muted">{hostname(hit.url)}</span>
          </div>
        ))}
        {hits.length === 0 && search.length >= 2 && !found.isFetching ? (
          <p className="px-3 py-2 text-muted">{t('desktop.quick.empty')}</p>
        ) : null}
      </div>
      <p className="border-t border-border px-4 py-2 text-xs text-muted">
        {t('desktop.quick.keys')}
      </p>
    </main>
  );
}
