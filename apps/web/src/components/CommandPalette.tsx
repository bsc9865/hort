import { SUPPORTED_LOCALES, type Bookmark } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { meQuery } from '../api/auth.js';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { collectionTotals } from '../lib/collection-totals.js';
import { api, unwrap } from '../api/client.js';
import { collectionsQuery } from '../api/collections.js';
import { dashboardQuery } from '../api/dashboard.js';
import { fuzzyScore } from '../lib/fuzzy.js';
import { looserQuery } from '../lib/looser-query.js';
import { THEMES, setTheme } from '../lib/theme.js';
import { useDebounced } from '../lib/use-debounced.js';
import { recordOpen } from '../lib/opens.js';
import { aiStatusQuery } from '../api/ai.js';
import { hostname } from '../lib/url.js';
import { useChooseLocale } from '../lib/use-choose-locale.js';
import { useDesktopInfo } from '../lib/use-desktop-info.js';
import { useSwitchServer } from './ServerSwitcher.js';
import { startTour } from '../lib/tour.js';

type GroupKey = 'actions' | 'collections' | 'tabs' | 'bookmarks' | 'didYouMean';

interface Command {
  id: string;
  label: string;
  /** Extra words that should find the command (synonyms), weighted lower than the label. */
  keywords?: string;
  /** Right-aligned hint: shortcut, domain, path. */
  meta?: string;
  run: () => void;
}

interface CommandPaletteProps {
  onClose: () => void;
  onAddBookmark: () => void;
  onSignOut: () => void;
}

const PER_GROUP = 8;

/** True when `label` starts with `query`, or one of its words does (case-insensitive). */
export function startsWithWord(label: string, query: string): boolean {
  const text = label.toLowerCase();
  const q = query.toLowerCase();
  if (q === '') return false;
  return text.startsWith(q) || [' ', '/', '-', '(', '.'].some((sep) => text.includes(sep + q));
}

/**
 * Ctrl/Cmd+K: one box for navigation, actions, collections, cockpit tabs and bookmarks.
 * ARIA 1.2 combobox with a grouped listbox; the input keeps focus (aria-activedescendant).
 * Rendered inside a Dialog; the parent mounts it only while open.
 */
export function CommandPalette({ onClose, onAddBookmark, onSignOut }: CommandPaletteProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const me = useQuery(meQuery).data;
  const collections = useQuery(collectionsQuery).data ?? [];
  // Counted with their sub-collections, as in the sidebar.
  const totals = collectionTotals(collections);
  const aiChat = useQuery(aiStatusQuery).data?.features.chat ?? false;
  const tabs = useQuery(dashboardQuery).data?.tabs ?? [];
  const servers = useDesktopInfo().data?.servers ?? [];
  const switchServer = useSwitchServer();
  const chooseLocale = useChooseLocale();
  const search = useDebounced(query.trim(), 200);
  const bookmarks = useQuery({
    queryKey: ['palette-bookmarks', search],
    // Nothing found: a forgiving second try with the front parts of the words, like the search
    // page's "Did you mean …?" (typos usually sit further back: "chefkoh" → "chefk").
    queryFn: async ({ signal }): Promise<{ items: Bookmark[]; loose: boolean }> => {
      const find = async (q: string) =>
        (
          await unwrap(
            api.GET('/bookmarks', { params: { query: { q, limit: PER_GROUP } }, signal }),
          )
        ).items;
      const items = await find(search);
      const loose = looserQuery(search);
      if (items.length > 0 || loose === search) return { items, loose: false };
      return { items: await find(loose), loose: true };
    },
    enabled: search.length >= 2,
    placeholderData: (previous) => previous,
    staleTime: 30 * 1000,
  });

  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  const go = (to: string, extra: Record<string, unknown> = {}) =>
    run(() => {
      void navigate({ to, ...extra });
    });

  const actions: Command[] = [
    { id: 'go-cockpit', label: t('palette.goCockpit'), run: go('/') },
    // Desktop and iPhone app with several servers (ADR 0092).
    ...servers
      .filter((server) => !server.active)
      .map((server) => ({
        id: `server-${server.id}`,
        label: t('palette.switchServer', { name: server.name }),
        keywords: t('palette.serverKeywords'),
        run: run(() => {
          switchServer(server.id);
        }),
      })),
    { id: 'go-library', label: t('palette.goLibrary'), run: go('/library') },
    {
      id: 'go-catalog',
      label: t('palette.goCatalog'),
      run: go('/library', { search: { view: 'catalog' } }),
    },
    {
      id: 'go-trash',
      label: t('palette.goTrash'),
      run: go('/library', { search: { view: 'trash' } }),
    },
    {
      id: 'go-broken',
      label: t('palette.goBroken'),
      keywords: t('palette.brokenKeywords'),
      run: go('/library', { search: { q: 'is:broken' } }),
    },
    {
      id: 'go-highlights',
      label: t('palette.goHighlights'),
      keywords: t('palette.highlightsKeywords'),
      run: go('/highlights'),
    },
    {
      id: 'go-tags',
      label: t('palette.goTags'),
      keywords: t('palette.tagsKeywords'),
      run: go('/tags'),
    },
    {
      id: 'from-collections',
      label: t('palette.fromCollections'),
      keywords: 'cockpit import folders ordner sammlungen tabs',
      run: go('/', { search: { create: 'from-collections' } }),
    },
    {
      id: 'go-duplicates',
      label: t('palette.goDuplicates'),
      keywords: t('palette.duplicatesKeywords'),
      run: go('/duplicates'),
    },
    {
      id: 'go-rules',
      label: t('palette.goRules'),
      keywords: t('palette.rulesKeywords'),
      run: go('/rules'),
    },
    ...(aiChat
      ? [
          {
            id: 'go-ask',
            label: t('palette.goAsk'),
            keywords: t('palette.askKeywords'),
            run: go('/ask'),
          },
        ]
      : []),
    {
      id: 'go-review',
      label: t('palette.goReview'),
      keywords: t('palette.reviewKeywords'),
      run: go('/review'),
    },
    {
      id: 'go-rediscover',
      label: t('palette.goRediscover'),
      keywords: t('palette.rediscoverKeywords'),
      run: go('/rediscover'),
    },
    {
      id: 'go-tidy',
      label: t('palette.goTidy'),
      keywords: t('palette.tidyKeywords'),
      run: go('/tidy'),
    },
    { id: 'go-settings', label: t('palette.goSettings'), run: go('/settings') },
    {
      id: 'start-tour',
      label: t('palette.startTour'),
      keywords: t('palette.helpKeywords'),
      run: run(startTour),
    },
    {
      id: 'go-help',
      label: t('palette.goHelp'),
      keywords: t('palette.helpKeywords'),
      run: go('/help'),
    },
    {
      id: 'add',
      label: t('palette.addBookmark'),
      keywords: t('palette.addKeywords'),
      meta: 'N',
      run: run(onAddBookmark),
    },
    ...(
      [
        ['import', 'import'],
        ['export', 'export'],
        ['bookmarklet', 'bookmarklet'],
        ['api-tokens', 'tokens'],
        ['shared-links', 'sharedLinks'],
        ['install', 'install'],
        ['trash-settings', 'trashSettings'],
        ['link-check', 'linkCheck'],
        ['archive-settings', 'archive'],
      ] as const
    ).map(([hash, key]) => ({
      id: `settings-${hash}`,
      label: t(`palette.settings.${key}`),
      keywords: t('palette.settingsKeywords'),
      run: go('/settings', { hash }),
    })),
    ...THEMES.map((theme) => ({
      id: `theme-${theme}`,
      label: t('palette.theme', { theme: t(`theme.${theme}`) }),
      keywords: t('palette.themeKeywords'),
      run: run(() => {
        setTheme(theme);
      }),
    })),
    ...SUPPORTED_LOCALES.map((locale) => ({
      id: `language-${locale}`,
      label: t('palette.language', { language: t(`language.${locale}`) }),
      keywords: 'language sprache',
      run: run(() => {
        chooseLocale(locale);
      }),
    })),
    { id: 'sign-out', label: t('auth.logout'), keywords: 'logout abmelden', run: run(onSignOut) },
    // For administrators and developers: after the everyday commands.
    {
      id: 'go-api-docs',
      label: t('palette.goApiDocs'),
      keywords: t('palette.apiDocsKeywords'),
      run: go('/api-docs'),
    },
    ...(me?.role === 'admin'
      ? [
          {
            id: 'go-admin',
            label: t('palette.goAdmin'),
            keywords: t('palette.adminKeywords'),
            run: go('/admin'),
          },
        ]
      : []),
  ];

  const ranked = (commands: Command[], limit: number) =>
    commands
      .map((command) => ({ command, score: fuzzyScore(query, command.label, command.keywords) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.command);

  const trimmed = query.trim();
  const bookmarkHits: Command[] = (
    search.length >= 2 && search === trimmed ? (bookmarks.data?.items ?? []) : []
  ).map((bookmark) => ({
    id: `bookmark-${bookmark.id}`,
    label: bookmark.title || hostname(bookmark.url),
    meta: hostname(bookmark.url),
    run: run(() => {
      window.open(bookmark.url, '_blank', 'noopener,noreferrer');
      recordOpen(bookmark.id);
    }),
  }));
  const loose = bookmarks.data?.loose === true && bookmarkHits.length > 0;
  const bookmarkGroup: [GroupKey, Command[]] = [
    loose ? 'didYouMean' : 'bookmarks',
    trimmed
      ? [
          // Found bookmarks first, so Enter opens the best one; searching the library is next.
          ...bookmarkHits,
          {
            id: 'search',
            label: t('palette.searchFor', { query: trimmed }),
            meta: '/',
            run: go('/library', { search: { q: trimmed } }),
          },
        ]
      : [],
  ];
  const groups: [GroupKey, Command[]][] = [
    ['actions', ranked(actions, trimmed ? PER_GROUP : actions.length)],
    [
      'collections',
      trimmed
        ? ranked(
            collections.map((collection) => ({
              id: `collection-${collection.id}`,
              label: collection.path,
              meta: String(totals.get(collection.id) ?? collection.bookmarkCount),
              run: go('/library', { search: { collection: collection.id } }),
            })),
            PER_GROUP,
          )
        : [],
    ],
    [
      'tabs',
      trimmed
        ? ranked(
            tabs.map((tab) => ({
              id: `tab-${tab.id}`,
              label: tab.name,
              run: go('/', { search: { tab: tab.id } }),
            })),
            PER_GROUP,
          )
        : [],
    ],
  ];
  // A bookmark whose name starts with the typed words is what people look for (ADR 0091),
  // unless a command, collection or tab starts with them as well.
  const otherHit = groups.some(([, commands]) =>
    commands.some((command) => startsWithWord(command.label, trimmed)),
  );
  if (bookmarkHits.some((hit) => startsWithWord(hit.label, trimmed)) && !otherHit) {
    groups.unshift(bookmarkGroup);
  } else {
    groups.push(bookmarkGroup);
  }
  const flat = groups.flatMap(([, commands]) => commands);
  const current = Math.min(active, Math.max(flat.length - 1, 0));

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${String(current)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + flat.length) % flat.length);
    } else if (event.key === 'Home' && event.ctrlKey) {
      setActive(0);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      flat[current]?.run();
    }
  }

  let index = -1;
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <input
        type="text"
        role="combobox"
        aria-label={t('palette.label')}
        aria-expanded={flat.length > 0}
        aria-controls={listId}
        aria-activedescendant={flat.length > 0 ? `${listId}-${String(current)}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        placeholder={t('palette.placeholder')}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        data-autofocus
        className="min-h-12 w-full rounded-md border border-border bg-bg px-4 py-2 text-[1.0625rem]"
      />
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={t('palette.results')}
        className="max-h-[60vh] overflow-y-auto"
      >
        {groups.map(([key, commands]) =>
          commands.length === 0 ? null : (
            <div key={key} role="group" aria-labelledby={`${id}-${key}`} className="mb-2">
              <div
                id={`${id}-${key}`}
                role="presentation"
                className="px-2.5 pt-2 pb-1.5 text-xs font-semibold tracking-[0.06em] text-muted uppercase"
              >
                {t(`palette.groups.${key}`)}
              </div>
              {commands.map((command) => {
                index += 1;
                const itemIndex = index;
                return (
                  // Keyboard use goes through the input (aria-activedescendant); the mouse is extra.
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                  <div
                    key={command.id}
                    id={`${listId}-${String(itemIndex)}`}
                    data-index={itemIndex}
                    role="option"
                    tabIndex={-1}
                    aria-selected={itemIndex === current}
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onMouseMove={() => {
                      if (itemIndex !== current) setActive(itemIndex);
                    }}
                    onClick={command.run}
                    className="flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-md px-2.5 py-2 text-[0.9375rem] aria-selected:bg-accent-soft aria-selected:text-accent-ink"
                  >
                    <span className="truncate">{command.label}</span>
                    {command.meta ? (
                      <span className="shrink-0 text-xs text-muted" aria-hidden="true">
                        {command.meta}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ),
        )}
        {flat.length === 0 ? (
          <p role="status" className="px-2 py-3 text-sm text-muted">
            {t('palette.empty')}
          </p>
        ) : null}
      </div>
      <p className="text-xs text-muted">{t('palette.hint')}</p>
    </div>
  );
}
