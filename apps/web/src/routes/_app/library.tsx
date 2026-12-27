import { formatOperator } from '@hort/search';
import {
  BOOKMARK_SORTS,
  SEARCH_MODES,
  type BookmarkSort,
  type CollectionSummary,
  type SearchMode,
} from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import type { LibraryView } from '../../api/bookmarks.js';
import { bookmarkQuery } from '../../api/bookmarks.js';
import { aiStatusQuery } from '../../api/ai.js';
import { collectionApi, collectionKeys, collectionsQuery } from '../../api/collections.js';
import { settingsQuery } from '../../api/settings.js';
import { useListingView } from '../../lib/use-listing-view.js';
import { BookmarkList } from '../../components/BookmarkList.js';
import { Button } from '../../components/Button.js';
import { CollectionForm } from '../../components/CollectionForm.js';
import { DeleteCollection } from '../../components/DeleteCollection.js';
import { SharedNav } from '../../components/SharedNav.js';
import { CollectionTree } from '../../components/CollectionTree.js';
import { Dialog } from '../../components/Dialog.js';
import { FeedManager } from '../../components/FeedManager.js';
import { FilterBar } from '../../components/FilterBar.js';
import { AddIcon, ChevronDownIcon, MoreIcon } from '../../components/icons.js';
import { useToast } from '../../components/Toast.js';
import { TrashDropZone } from '../../components/TrashDropZone.js';
import { downloadCollectionEpub } from '../../lib/download-epub.js';
import { useSavedDownloadToast } from '../../components/DesktopDownloads.js';
import { Menu, MENU_ITEM } from '../../components/Menu.js';
import { OperatorHint } from '../../components/OperatorHint.js';
import { SearchAlso } from '../../components/SearchAlso.js';
import { SearchHelp } from '../../components/SearchHelp.js';
import { CollectionShareTabs } from '../../components/CollectionShareTabs.js';
import { MergeCollection } from '../../components/MergeCollection.js';
import { TrashHeader } from '../../components/TrashHeader.js';
import { HelpButton } from '../../help/HelpButton.js';

const TOOLS = [
  { key: 'duplicates', to: '/duplicates' },
  { key: 'tags', to: '/tags' },
  { key: 'highlights', to: '/highlights' },
  { key: 'rules', to: '/rules' },
  { key: 'ask', to: '/ask' },
  { key: 'rediscover', to: '/rediscover' },
  { key: 'tidy', to: '/tidy' },
] as const;

export const Route = createFileRoute('/_app/library')({
  // Search, view and collection live in the URL: shareable, bookmarkable, back/forward work.
  validateSearch: z.object({
    q: z.string().max(1000).optional().catch(undefined),
    view: z.enum(['catalog', 'trash']).optional().catch(undefined),
    collection: z.string().max(64).optional().catch(undefined),
    /** "Find similar" (ADR 0047): bookmarks close in meaning to this one. */
    similar: z.string().max(64).optional().catch(undefined),
    /** Where the search looks for the words (ADR 0089); omitted: everywhere. */
    mode: z.enum(['text', 'content', 'meaning']).optional().catch(undefined),
  }),
  component: LibraryPage,
});

type Editing =
  | { mode: 'create'; parentId: string | null; smartQuery?: string }
  | { mode: 'edit'; collection: CollectionSummary }
  | null;

function LibraryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    q = '',
    view: viewParam,
    collection: collectionId,
    similar,
    mode = 'all',
  } = Route.useSearch();
  const similarTo = useQuery({ ...bookmarkQuery(similar ?? ''), enabled: similar !== undefined });
  const searching = q.trim() !== '';
  const view: LibraryView = viewParam ?? 'library';
  const retentionDays = useQuery({ ...settingsQuery, enabled: view === 'trash' || searching }).data
    ?.trashRetentionDays;
  const collections = useQuery(collectionsQuery);
  const aiFeatures = useQuery(aiStatusQuery).data?.features;
  const aiChat = aiFeatures?.chat ?? false;
  const byMeaning = aiFeatures?.semanticSearch ?? false;
  const current = collections.data?.find((c) => c.id === collectionId);
  // A smart list shows its saved search (ADR 0044); filters refine that search.
  const smartQuery = current?.smartQuery ?? null;
  const [editing, setEditing] = useState<Editing>(null);
  // Phones: the collection tree opens as a full-screen panel instead of a sidebar.
  const [pickingCollection, setPickingCollection] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [feedOpen, setFeedOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [merging, setMerging] = useState(false);
  const [treeCommand, setTreeCommand] = useState<{ kind: 'expand' | 'collapse'; at: number }>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const showSaved = useSavedDownloadToast();
  const sortByName = useMutation({
    mutationFn: collectionApi.sortByName,
    onSuccess: (sorted) => {
      queryClient.setQueryData(collectionKeys.all, sorted.items);
      toast(t('collections.sorted'));
    },
  });
  const closeFeed = useCallback(() => {
    setFeedOpen(false);
  }, []);
  const closeShare = useCallback(() => {
    setSharing(false);
  }, [setSharing]);
  const closePicker = useCallback(() => {
    setPickingCollection(false);
  }, [setPickingCollection]);
  const close = useCallback(() => {
    setEditing(null);
  }, [setEditing]);

  const scope = collectionId ? { collection: collectionId } : {};
  // Each collection can keep its own layout and order; elsewhere the general one applies
  // (ADR 0106, kept in the account).
  const { layout, setLayout, sort, setSort, applyToAll, canApplyToAll } =
    useListingView(collectionId);
  const [confirmApply, setConfirmApply] = useState(false);
  const closeApply = useCallback(() => {
    setConfirmApply(false);
  }, []);
  const tracksOpens = useQuery(settingsQuery).data?.trackOpens ?? true;
  // Searches and smart lists keep their own order.
  const sortable = !searching && smartQuery === null;
  const [selecting, setSelecting] = useState(false);
  // Filters are search operators; the first filter keeps the current context.
  const context =
    smartQuery ??
    [
      current ? formatOperator('in', current.path) : '',
      view === 'catalog' ? 'is:catalog' : view === 'trash' ? 'is:trashed' : '',
    ]
      .filter(Boolean)
      .join(' ');
  const onFilter = (next: string) => {
    const keep = { ...scope, ...(viewParam ? { view: viewParam } : {}) };
    void navigate({
      to: '/library',
      search: next === '' || next === context ? keep : { ...keep, q: next },
      // Refining filters replaces the history entry (typing a date fires several changes).
      replace: searching,
    });
  };
  const tabClass =
    'flex min-h-10 items-center rounded-[0.625rem] px-3.5 text-sm whitespace-nowrap text-fg-secondary hover:text-fg aria-[current=page]:bg-surface aria-[current=page]:font-semibold aria-[current=page]:text-fg aria-[current=page]:shadow-sm';
  const viewTitle =
    view === 'catalog'
      ? t('catalog.catalogTitle')
      : view === 'trash'
        ? t('trash.title')
        : t('pages.library.title');

  // Expand/collapse all and sort by name – in the sidebar and in the phone's collection panel.
  const treeMenu = (up = false) => (
    <Menu
      label={t('collections.treeActions')}
      up={up}
      button={<MoreIcon />}
      buttonClassName="-ms-1 flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-muted hover:text-fg"
    >
      {(close) => (
        <>
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={() => {
              close();
              setTreeCommand({ kind: 'expand', at: Date.now() });
            }}
          >
            {t('collections.expandAll')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={() => {
              close();
              setTreeCommand({ kind: 'collapse', at: Date.now() });
            }}
          >
            {t('collections.collapseAll')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={() => {
              close();
              sortByName.mutate();
            }}
          >
            {t('collections.sortByName')}
          </button>
        </>
      )}
    </Menu>
  );

  return (
    // minmax(0, 1fr): a long collection path must not widen the page on phones.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[16.5rem_minmax(0,1fr)]">
      <Button
        variant="secondary"
        className="min-w-0 justify-between md:hidden"
        aria-haspopup="dialog"
        onClick={() => {
          setPickingCollection(true);
        }}
      >
        <span className="truncate">
          {t('collections.current', { name: current ? current.path : t('collections.all') })}
        </span>
        <span aria-hidden="true">▾</span>
      </Button>
      <aside className="hidden flex-col gap-3 rounded-xl border border-border bg-surface p-4 md:sticky md:flex md:top-4 md:max-h-[calc(100vh-6rem)] md:self-start md:overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h2 className="px-1.5 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
            {t('collections.title')}
          </h2>
          <button
            type="button"
            aria-label={t('collections.new')}
            title={t('collections.new')}
            className="ms-auto flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-muted hover:text-fg"
            onClick={() => {
              setEditing({ mode: 'create', parentId: null });
            }}
          >
            <AddIcon className="size-4" />
          </button>
          {treeMenu()}
        </div>
        {collections.data ? (
          <CollectionTree
            collections={collections.data}
            selectedId={collectionId}
            view={view}
            command={treeCommand}
          />
        ) : null}
        <SharedNav />
      </aside>

      {similar ? (
        <div className="flex min-w-0 flex-col gap-4">
          <h1 className="text-3xl md:text-[1.875rem]">
            {t('ai.similarTitle', {
              title: similarTo.data ? similarTo.data.title || similarTo.data.url : '…',
            })}
          </h1>
          <p className="text-sm text-muted">{t('ai.similarHint')}</p>
          <BookmarkList emptyText={t('ai.similarEmpty')} similarTo={similar} layout={layout} />
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex items-center gap-2">
            <h1 className="text-3xl md:text-[1.875rem]">
              {!searching && current?.icon ? (
                <span aria-hidden="true" className="me-2">
                  {current.icon}
                </span>
              ) : null}
              {searching ? t('search.resultsTitle') : current ? current.path : viewTitle}
            </h1>
            <HelpButton
              topic={searching ? 'search' : 'library'}
              label={searching ? t('search.resultsTitle') : t('nav.library')}
            />
          </div>
          {searching ? (
            <SearchModes
              mode={mode}
              byMeaning={byMeaning}
              onChange={(next) => {
                void navigate({
                  to: '/library',
                  search: (prev) => ({ ...prev, mode: next === 'all' ? undefined : next }),
                  replace: true,
                });
              }}
            />
          ) : null}
          {!searching && current ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setEditing({ mode: 'edit', collection: current });
                }}
              >
                {smartQuery === null ? t('collections.edit') : t('smartLists.edit')}
              </Button>
              {smartQuery === null ? (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditing({ mode: 'create', parentId: current.id });
                    }}
                  >
                    {t('collections.newSub')}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={t('shares.shareCollectionLabel', { name: current.path })}
                    onClick={() => {
                      setSharing(true);
                    }}
                  >
                    {t('shares.share')}
                  </Button>
                </>
              ) : null}
              {/* Less frequent: feed, e-book and deleting, in one menu (calmer header). */}
              <Menu
                label={t('collections.moreActions', { name: current.path })}
                button={<MoreIcon />}
                buttonClassName="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border bg-surface hover:bg-surface-muted"
              >
                {(close) => (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className={MENU_ITEM}
                      onClick={() => {
                        close();
                        setFeedOpen(true);
                      }}
                    >
                      {t('feeds.button')}
                    </button>
                    {smartQuery === null ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className={MENU_ITEM}
                          onClick={() => {
                            close();
                            toast(t('collections.epubPreparing'));
                            void downloadCollectionEpub(current.id).then((result) => {
                              if (!result.ok) {
                                toast(
                                  result.reason === 'none'
                                    ? t('collections.epubNone')
                                    : t('collections.epubFailed'),
                                );
                              } else if (result.articles < result.bookmarks) {
                                toast(
                                  t('collections.epubPartial', {
                                    count: result.bookmarks,
                                    articles: result.articles,
                                  }),
                                );
                              } else if (result.saved) {
                                showSaved(result.saved);
                              }
                            });
                          }}
                        >
                          {t('collections.epub')}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className={MENU_ITEM}
                          onClick={() => {
                            close();
                            setMerging(true);
                          }}
                        >
                          {t('collections.mergeAction')}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className={`${MENU_ITEM} text-danger`}
                          onClick={() => {
                            close();
                            setDeleting(true);
                          }}
                        >
                          {t('collections.delete')}
                        </button>
                      </>
                    ) : null}
                  </>
                )}
              </Menu>
            </div>
          ) : null}
          {searching ? <OperatorHint q={q} onApply={onFilter} /> : null}
          {searching ? <SearchAlso q={q} /> : null}
          {searching ? (
            // Phones: the results start sooner; the syntax help is for keyboards anyway.
            <div className="hidden sm:block">
              <SearchHelp />
            </div>
          ) : smartQuery !== null ? (
            <p className="text-sm text-muted">
              {t('smartLists.shows')} <code className="rounded bg-surface px-1">{smartQuery}</code>
            </p>
          ) : (
            <nav aria-label={t('catalog.viewsLabel')}>
              <ul className="inline-flex max-w-full flex-wrap gap-1 rounded-md bg-surface-muted p-1">
                <li>
                  <Link
                    to="/library"
                    search={{ ...scope, view: undefined }}
                    className={tabClass}
                    // Active only without ?view= (an empty search would match any URL).
                    activeOptions={{ includeSearch: true, explicitUndefined: true }}
                  >
                    {t('catalog.library')}
                  </Link>
                </li>
                <li>
                  <Link
                    to="/library"
                    search={{ ...scope, view: 'catalog' }}
                    className={tabClass}
                    activeOptions={{ includeSearch: true }}
                  >
                    {t('catalog.catalog')}
                  </Link>
                </li>
                <li>
                  <Link
                    to="/library"
                    search={{ ...scope, view: 'trash' }}
                    className={tabClass}
                    activeOptions={{ includeSearch: true }}
                  >
                    {t('trash.view')}
                  </Link>
                </li>
                <li>
                  {/* Tools work on the whole library; they live in one menu (ADR 0091). */}
                  {/* Opens toward the left: to the right it would cover the layout and sort
                      controls of the toolbar below. */}
                  <Menu
                    label={t('catalog.tools')}
                    align="end"
                    button={
                      <>
                        {t('catalog.tools')}
                        <ChevronDownIcon />
                      </>
                    }
                    buttonClassName={`${tabClass} gap-1`}
                  >
                    {() => (
                      <>
                        {TOOLS.filter((tool) => tool.to !== '/ask' || aiChat).map((tool) => (
                          <Link
                            key={tool.to}
                            to={tool.to}
                            role="menuitem"
                            aria-describedby={`tool-${tool.key}`}
                            className={`${MENU_ITEM} flex-col items-start justify-center gap-0 py-1.5`}
                          >
                            {t(`${tool.key}.navLink`)}
                            {/* One line on what it does; read as the description, not the name. */}
                            <span
                              id={`tool-${tool.key}`}
                              aria-hidden="true"
                              className="text-xs font-normal text-muted"
                            >
                              {t(`catalog.toolHints.${tool.key}`)}
                            </span>
                          </Link>
                        ))}
                      </>
                    )}
                  </Menu>
                </li>
              </ul>
            </nav>
          )}
          {/* Inside a collection, filters need its name (in:"…"): wait until it is known. */}
          {collectionId && collections.isPending ? null : (
            <FilterBar
              query={q}
              context={context}
              onChange={onFilter}
              toolbar={
                <div className="ms-auto flex flex-wrap items-center justify-end gap-2 text-sm">
                  {/* Phones: both less frequent buttons in one menu, so the first result moves up
                      (review 3, M7). */}
                  {searching || !selecting ? (
                    <span className="sm:hidden">
                      <Menu
                        label={t('pages.library.moreActions')}
                        button={<MoreIcon />}
                        buttonClassName="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border bg-surface hover:bg-surface-muted"
                      >
                        {(close) => (
                          <>
                            {searching ? (
                              <button
                                type="button"
                                role="menuitem"
                                className={MENU_ITEM}
                                onClick={() => {
                                  close();
                                  setEditing({
                                    mode: 'create',
                                    parentId: null,
                                    smartQuery: q.trim(),
                                  });
                                }}
                              >
                                {t('smartLists.saveSearch')}
                              </button>
                            ) : null}
                            {selecting ? null : (
                              <button
                                type="button"
                                role="menuitem"
                                className={MENU_ITEM}
                                onClick={() => {
                                  close();
                                  setSelecting(true);
                                }}
                              >
                                {t('bulk.select')}
                              </button>
                            )}
                          </>
                        )}
                      </Menu>
                    </span>
                  ) : null}
                  {searching ? (
                    <span className="hidden sm:contents">
                      <Button
                        variant="secondary"
                        className="px-3 py-1.5"
                        onClick={() => {
                          setEditing({ mode: 'create', parentId: null, smartQuery: q.trim() });
                        }}
                      >
                        {t('smartLists.saveSearch')}
                      </Button>
                    </span>
                  ) : null}
                  {/* Phones keep the compact layout; the switch is for larger screens. */}
                  <span id="layout-label" className="hidden sm:inline sm:text-muted">
                    {t('layout.label')}
                  </span>
                  <div
                    role="group"
                    aria-labelledby="layout-label"
                    className="hidden gap-1 rounded-md bg-surface-muted p-1 sm:inline-flex"
                  >
                    {(['compact', 'list', 'cards', 'moodboard'] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={layout === value}
                        onClick={() => {
                          setLayout(value);
                        }}
                        className="min-h-9 rounded-[0.625rem] px-3 text-sm text-fg-secondary hover:text-fg aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-fg aria-pressed:shadow-sm"
                      >
                        {t(`layout.${value}`)}
                      </button>
                    ))}
                  </div>
                  {sortable ? (
                    <span className="flex items-center gap-2">
                      <label htmlFor="listing-sort" className="text-sm sm:text-muted">
                        {t('sort.label')}
                      </label>
                      <select
                        id="listing-sort"
                        value={sort}
                        onChange={(event) => {
                          setSort(event.target.value as BookmarkSort);
                        }}
                        className="min-h-9 rounded-md border border-border bg-surface px-2 text-sm"
                      >
                        {BOOKMARK_SORTS.map((value) => (
                          <option
                            key={value}
                            value={value}
                            // Without the open counter there is nothing to sort by.
                            disabled={
                              !tracksOpens && (value === 'mostOpened' || value === 'lastOpened')
                            }
                          >
                            {t(`sort.${value}`)}
                          </option>
                        ))}
                      </select>
                    </span>
                  ) : null}
                  {collectionId && canApplyToAll ? (
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5"
                      onClick={() => {
                        setConfirmApply(true);
                      }}
                    >
                      {t('sort.applyToAll')}
                    </Button>
                  ) : null}
                  {selecting ? null : (
                    <span className="hidden sm:contents">
                      <Button
                        variant="secondary"
                        className="px-3 py-1.5"
                        onClick={() => {
                          setSelecting(true);
                        }}
                      >
                        {t('bulk.select')}
                      </Button>
                    </span>
                  )}
                </div>
              }
            />
          )}
          {!searching && view === 'trash' ? <TrashHeader /> : null}
          <BookmarkList
            emptyText={
              view === 'catalog'
                ? t('catalog.emptyCatalog')
                : view === 'trash'
                  ? t('trash.empty')
                  : smartQuery !== null
                    ? t('smartLists.empty')
                    : current
                      ? t('collections.empty')
                      : t('pages.library.empty')
            }
            {...(retentionDays === undefined ? {} : { retentionDays })}
            q={q}
            view={view}
            {...(collectionId ? { collectionId } : {})}
            mode={searching ? mode : 'all'}
            layout={layout}
            {...(sortable ? { sort } : {})}
            selection={{ selecting, onChange: setSelecting }}
          />
        </div>
      )}

      {/* Dragging bookmarks shows a trash drop zone (issue #7); not in the trash itself. */}
      {view === 'trash' ? null : <TrashDropZone />}

      <Dialog open={confirmApply} onClose={closeApply} title={t('sort.applyTitle')}>
        <p className="text-sm">
          {t('sort.applyText', {
            layout: t(`layout.${layout}`),
            sort: t(`sort.${sort}`),
          })}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={closeApply}>
            {t('sort.applyCancel')}
          </Button>
          <Button
            onClick={() => {
              applyToAll();
              closeApply();
              toast(t('sort.applied'));
            }}
          >
            {t('sort.applyConfirm')}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={sharing && current !== undefined}
        onClose={closeShare}
        title={t('shares.dialogTitle', { name: current?.path ?? '' })}
      >
        {current ? (
          <>
            <CollectionShareTabs collectionId={current.id} path={current.path} />
            <div className="flex justify-end">
              <Button variant="secondary" onClick={closeShare}>
                {t('shares.close')}
              </Button>
            </div>
          </>
        ) : null}
      </Dialog>

      <Dialog
        open={feedOpen && current !== undefined}
        onClose={closeFeed}
        title={t('feeds.dialogTitle', { name: current?.path ?? '' })}
      >
        {current ? (
          <>
            <FeedManager collectionId={current.id} />
            <div className="flex justify-end">
              <Button variant="secondary" onClick={closeFeed}>
                {t('shares.close')}
              </Button>
            </div>
          </>
        ) : null}
      </Dialog>

      <Dialog open={pickingCollection} onClose={closePicker} title={t('collections.title')}>
        {/* Choosing a collection (a link) closes the panel. */}
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- delegation only; the links themselves are keyboard accessible (Enter fires click) */}
        <div
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest('a')) closePicker();
          }}
        >
          {collections.data ? (
            <CollectionTree
              collections={collections.data}
              selectedId={collectionId}
              view={view}
              command={treeCommand}
            />
          ) : null}
          <SharedNav />
        </div>
        <div className="flex justify-between gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              closePicker();
              setEditing({ mode: 'create', parentId: null });
            }}
          >
            {t('collections.new')}
          </Button>
          {treeMenu(true)}
          <Button onClick={closePicker}>{t('collections.close')}</Button>
        </div>
      </Dialog>

      <Dialog
        open={merging && current !== undefined}
        onClose={() => {
          setMerging(false);
        }}
        title={t('collections.mergeTitle', { name: current?.path ?? '' })}
      >
        {current ? (
          <>
            <MergeCollection
              collection={current}
              all={collections.data ?? []}
              onMerged={(target) => {
                setMerging(false);
                void navigate({
                  to: '/library',
                  search: viewParam
                    ? { view: viewParam, collection: target.id }
                    : { collection: target.id },
                });
              }}
            />
            <div className="flex justify-end">
              <Button
                variant="secondary"
                onClick={() => {
                  setMerging(false);
                }}
              >
                {t('collections.cancel')}
              </Button>
            </div>
          </>
        ) : null}
      </Dialog>

      <Dialog
        open={deleting && current !== undefined}
        onClose={() => {
          setDeleting(false);
        }}
        title={t('collections.delete')}
      >
        {current ? (
          <DeleteCollection
            collection={current}
            empty={
              current.bookmarkCount === 0 &&
              !(collections.data ?? []).some((c) => c.parentId === current.id)
            }
            asking
            onCancel={() => {
              setDeleting(false);
            }}
            onDeleted={() => {
              setDeleting(false);
              void navigate({ to: '/library', search: viewParam ? { view: viewParam } : {} });
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={editing !== null}
        onClose={close}
        title={
          editing?.mode === 'edit'
            ? editing.collection.smartQuery === null
              ? t('collections.editTitle')
              : t('smartLists.editTitle')
            : editing?.smartQuery === undefined
              ? t('collections.createTitle')
              : t('smartLists.createTitle')
        }
      >
        {editing ? (
          <CollectionForm
            {...(editing.mode === 'edit'
              ? { collection: editing.collection }
              : {
                  parentId: editing.parentId,
                  ...(editing.smartQuery === undefined ? {} : { smartQuery: editing.smartQuery }),
                })}
            onCancel={close}
            onSaved={(saved) => {
              close();
              void navigate({
                to: '/library',
                search:
                  saved.smartQuery === null && viewParam
                    ? { view: viewParam, collection: saved.id }
                    : { collection: saved.id },
              });
            }}
            onDeleted={() => {
              close();
              void navigate({ to: '/library', search: viewParam ? { view: viewParam } : {} });
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

/** Where the search looks (docs/DESIGN.md, ADR 0089): everything, own text, full text, meaning. */
function SearchModes({
  mode,
  byMeaning,
  onChange,
}: {
  mode: SearchMode;
  byMeaning: boolean;
  onChange: (mode: SearchMode) => void;
}) {
  const { t } = useTranslation();
  const modes = SEARCH_MODES.filter((each) => each !== 'meaning' || byMeaning);
  return (
    <div role="group" aria-label={t('search.modes.label')} className="flex flex-wrap gap-1.5">
      {modes.map((each) => (
        <button
          key={each}
          type="button"
          aria-pressed={mode === each}
          onClick={() => {
            onChange(each);
          }}
          className="min-h-9 rounded-full border border-border bg-surface px-3.5 text-[0.8125rem] text-fg-secondary hover:bg-surface-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent-ink"
        >
          {t(`search.modes.${each}`)}
        </button>
      ))}
    </div>
  );
}
