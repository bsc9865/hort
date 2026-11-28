import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { HortClient } from '../lib/client.js';
import { searchUrl, type FoundBookmark } from '../lib/quick-find.js';
import type { Connection } from '../lib/settings.js';

export interface QuickFindDeps {
  loadConnection: () => Promise<Connection | null>;
  createClient: (connection: Connection) => Pick<HortClient, 'search' | 'recordOpen'>;
  openUrl: (url: string) => void;
  openOptions: () => void;
  close: () => void;
}

const RESULTS = 8;
const DEBOUNCE_MS = 150;

/**
 * Quick find (ADR 0046): opened with the hotkey in a small window. Type, pick with the arrow
 * keys, Enter opens the bookmark in a new tab; the last entry searches the library.
 */
export function QuickFind({ deps }: { deps: QuickFindDeps }) {
  const { t } = useTranslation();
  const listId = useId();
  const [connection, setConnection] = useState<Connection | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<FoundBookmark[]>([]);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void deps.loadConnection().then(setConnection);
  }, [deps]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!connection || trimmed === '') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      deps
        .createClient(connection)
        .search(trimmed, RESULTS)
        .then(
          (found) => {
            if (cancelled) return;
            setHits(found);
            setActive(0);
            setFailed(false);
          },
          () => {
            if (!cancelled) setFailed(true);
          },
        );
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [connection, deps, query]);

  if (connection === undefined) return null;
  if (connection === null) {
    return (
      <main className="flex flex-col gap-3 p-4">
        <h1 className="text-lg font-semibold">{t('extension.quickFind.title')}</h1>
        <p>{t('extension.notConnected')}</p>
        <button
          type="button"
          className="self-start rounded-md bg-accent px-3 py-1.5 text-accent-fg"
          onClick={deps.openOptions}
        >
          {t('extension.openSettings')}
        </button>
      </main>
    );
  }

  const trimmed = query.trim();
  // Results of an earlier query are not shown once the box is empty.
  const shown = trimmed === '' ? [] : hits;
  // The bookmarks, then "search the library" as the last option.
  const options = trimmed === '' ? 0 : shown.length + 1;
  const open = (index: number) => {
    const hit = shown[index];
    deps.openUrl(hit ? hit.url : searchUrl(connection.serverUrl, trimmed));
    if (hit) {
      // Usage tracking (ADR 0049); keepalive lets it finish while the window closes.
      deps
        .createClient(connection)
        .recordOpen(hit.id)
        .catch((error: unknown) => {
          console.warn('Could not count the opening', error);
        });
    }
    deps.close();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && options > 0) {
      event.preventDefault();
      setActive((current) => (current + 1) % options);
    } else if (event.key === 'ArrowUp' && options > 0) {
      event.preventDefault();
      setActive((current) => (current - 1 + options) % options);
    } else if (event.key === 'Enter' && options > 0) {
      event.preventDefault();
      open(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      deps.close();
    }
  };
  const optionId = (index: number) => `${listId}-${String(index)}`;
  const optionClass =
    'flex cursor-pointer flex-col rounded-md px-3 py-2 aria-selected:bg-accent aria-selected:text-accent-fg';

  return (
    <main className="flex flex-col gap-3 p-4">
      <h1 className="text-lg font-semibold">{t('extension.quickFind.title')}</h1>
      <input
        // The window opens for typing.
        // eslint-disable-next-line jsx-a11y/no-autofocus -- quick find is opened to type at once
        autoFocus
        type="search"
        role="combobox"
        aria-label={t('extension.quickFind.label')}
        aria-expanded={options > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        {...(options > 0 ? { 'aria-activedescendant': optionId(active) } : {})}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        onKeyDown={onKeyDown}
        placeholder={t('extension.quickFind.placeholder')}
        className="rounded-md border border-border bg-surface px-3 py-2 text-base"
      />
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {t('extension.omnibox.unreachable')}
        </p>
      ) : null}
      <div
        id={listId}
        role="listbox"
        aria-label={t('extension.quickFind.results')}
        className="flex flex-col gap-1"
      >
        {options > 0
          ? [
              ...shown.map((hit, index) => (
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the combobox input handles the keys
                <div
                  key={hit.id}
                  id={optionId(index)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === active}
                  className={optionClass}
                  onClick={() => {
                    open(index);
                  }}
                >
                  <span className="truncate font-medium">{hit.title.trim() || hit.url}</span>
                  <span className="truncate text-xs">{hit.url}</span>
                </div>
              )),
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the combobox input handles the keys
              <div
                key="search"
                id={optionId(shown.length)}
                role="option"
                tabIndex={-1}
                aria-selected={active === shown.length}
                className={optionClass}
                onClick={() => {
                  open(shown.length);
                }}
              >
                {t('extension.quickFind.searchLibrary', { query: trimmed })}
              </div>,
            ]
          : null}
      </div>
      <p className="text-xs text-muted">{t('extension.quickFind.help')}</p>
    </main>
  );
}
