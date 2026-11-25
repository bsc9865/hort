import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useHotkey } from '../lib/hotkeys.js';

const DEBOUNCE_MS = 200;

/**
 * Global search field: typing shows ranked results in the library (`/library?q=…`), the URL
 * stays the source of truth so back/forward and bookmarks work. "/" focuses the field.
 */
export function SearchBox() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useRouterState({ select: (state) => state.location });
  const onLibrary = location.pathname === '/library';
  const urlQuery = onLibrary ? ((location.search as { q?: string }).q ?? '') : '';
  const [value, setValue] = useState(urlQuery);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Follow the URL (back/forward, links) unless the user is typing right now.
  useEffect(() => {
    if (document.activeElement !== input.current) setValue(urlQuery);
  }, [urlQuery]);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  const go = useCallback(
    (q: string) => {
      clearTimeout(timer.current);
      const search = q.trim() ? { q } : {};
      // While typing on the results page, replace the history entry instead of adding one.
      void navigate({ to: '/library', search, replace: onLibrary });
    },
    [navigate, onLibrary],
  );

  useHotkey(
    '/',
    useCallback(() => {
      input.current?.focus();
      input.current?.select();
    }, []),
  );

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    go(value);
  }

  return (
    <form role="search" onSubmit={onSubmit} className="min-w-0 flex-1 md:w-64 md:flex-none">
      <label htmlFor="global-search" className="sr-only">
        {t('search.label')}
      </label>
      <input
        ref={input}
        id="global-search"
        type="search"
        value={value}
        placeholder={t('search.placeholder')}
        aria-keyshortcuts="/"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            go(next);
          }, DEBOUNCE_MS);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value !== '') {
            event.preventDefault();
            setValue('');
            go('');
          }
        }}
        // 16 px on phones: iOS zooms into smaller inputs on focus.
        className="w-full rounded-md border border-border bg-surface px-3 py-2 text-base md:py-1.5 md:text-sm"
      />
    </form>
  );
}
