import type { DashboardGroup } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useCallback, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { bookmarkKeys } from '../../api/bookmarks.js';
import { api, unwrap } from '../../api/client.js';
import { collectionsQuery } from '../../api/collections.js';
import { dashboardQuery } from '../../api/dashboard.js';
import { filterWords, matchCounts } from '../../lib/cockpit-filter.js';
import { useHotkey } from '../../lib/hotkeys.js';
import { coarsePointer } from '../../lib/pointer.js';
import { Button } from '../Button.js';
import { Dialog } from '../Dialog.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { Menu, MENU_ITEM } from '../Menu.js';
import { ShareManager } from '../ShareManager.js';
import { useToast } from '../Toast.js';
import { AddLinkForm } from './AddLinkForm.js';
import { EditLinkBookmark } from './EditLinkBookmark.js';
import { MoveLinkForm } from './MoveLinkForm.js';
import { CockpitAside } from './CockpitAside.js';
import { CockpitGreeting } from './CockpitGreeting.js';
import { CockpitWelcome } from './CockpitWelcome.js';
import { CockpitBoard } from './CockpitBoard.js';
import { FromCollectionsForm } from './FromCollectionsForm.js';
import { GroupForm } from './GroupForm.js';
import { TabForm } from './TabForm.js';
import { HelpButton } from '../../help/HelpButton.js';

const TOOLBAR_MENU =
  'inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-muted';

type DialogState =
  | { kind: 'tab-new' }
  | { kind: 'tab-edit'; tabId: string }
  | { kind: 'group-new'; tabId: string }
  | { kind: 'group-edit'; groupId: string }
  | { kind: 'link-add'; groupId: string }
  | { kind: 'link-edit'; bookmarkId: string }
  | { kind: 'link-move'; itemId: string; groupId: string; title: string }
  | { kind: 'from-collections' }
  | { kind: 'tab-share'; tabId: string }
  | null;

interface CockpitProps {
  /** Tab id from the URL; falls back to the first tab. */
  selectedTabId: string | undefined;
  onSelectTab: (tabId: string | undefined) => void;
  /** Start with "create from collections" open. */
  openFromCollections?: boolean;
  /** A dialog was closed (to clear the request that opened it). */
  onDialogClosed?: () => void;
}

export function Cockpit({
  selectedTabId,
  onSelectTab,
  openFromCollections = false,
  onDialogClosed,
}: CockpitProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const dashboard = useQuery(dashboardQuery);
  const emptyCockpit = dashboard.data?.tabs.length === 0;
  const collections = useQuery({ ...collectionsQuery, enabled: emptyCockpit });
  // A brand-new account (nothing saved at all) gets the welcome screen instead.
  const anything = useQuery({
    queryKey: [...bookmarkKeys.all, 'any'],
    queryFn: async ({ signal }) =>
      (await unwrap(api.GET('/bookmarks', { params: { query: { limit: 1 } }, signal }))).total,
    enabled: emptyCockpit,
  });
  const brandNew = anything.data === 0 && collections.data?.length === 0;
  const [dialog, setDialog] = useState<DialogState>(
    openFromCollections ? { kind: 'from-collections' } : null,
  );
  const close = useCallback(() => {
    setDialog(null);
    onDialogClosed?.();
  }, [onDialogClosed]);
  const [filter, setFilter] = useState('');
  const filterRef = useRef<HTMLInputElement>(null);
  const filterId = useId();
  const filterHintId = useId();
  const focusFilter = useCallback(() => {
    filterRef.current?.focus();
  }, []);
  useHotkey('f', focusFilter);

  // The heading is rendered in every state: the route announcer derives the page title from it.
  if (dashboard.isPending || dashboard.isError) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">{t('pages.cockpit.title')}</h1>
        {dashboard.isError ? (
          <ErrorAlert error={dashboard.error} />
        ) : (
          <p className="text-muted">{t('common.loading')}</p>
        )}
      </div>
    );
  }

  const { tabs } = dashboard.data;
  const tab = tabs.find((candidate) => candidate.id === selectedTabId) ?? tabs[0];
  const allGroups = tabs.flatMap((candidate) => candidate.groups);
  const findGroup = (id: string) => allGroups.find((group) => group.id === id);
  const tabOfGroup = (group: DashboardGroup) =>
    tabs.find((candidate) => candidate.id === group.tabId);
  const words = filterWords(filter);
  const counts = matchCounts(tabs, words);
  const here = tab ? (counts.get(tab.id) ?? 0) : 0;
  const elsewhere = [...counts.values()].reduce((sum, n) => sum + n, 0) - here;
  const otherTabs = tabs.filter((other) => other.id !== tab?.id && (counts.get(other.id) ?? 0) > 0);

  const onFilterKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && filter !== '') {
      event.preventDefault();
      setFilter('');
    } else if (event.key === 'Enter') {
      // Opens the first visible link in a new tab (still inside the key press: no popup block).
      event.preventDefault();
      document
        .querySelector<HTMLAnchorElement>('[role="tabpanel"] a[data-dashboard-link]')
        ?.click();
    }
  };

  const dialogTitle = (() => {
    switch (dialog?.kind) {
      case 'tab-new':
        return t('cockpit.tabDialogNew');
      case 'tab-edit':
        return t('cockpit.tabDialogEdit');
      case 'group-new':
        return t('cockpit.groupDialogNew');
      case 'group-edit':
        return t('cockpit.groupDialogEdit');
      case 'link-add':
        return t('cockpit.addLinkTitle', { group: findGroup(dialog.groupId)?.name ?? '' });
      case 'link-edit':
        return t('bookmarks.editTitle');
      case 'link-move':
        return t('cockpit.moveLinkTitle', { title: dialog.title });
      case 'from-collections':
        return t('cockpit.fromCollectionsTitle');
      case 'tab-share':
        return t('shares.dialogTitle', {
          name: tabs.find((c) => c.id === dialog.tabId)?.name ?? '',
        });
      default:
        return '';
    }
  })();

  const dialogContent = (() => {
    switch (dialog?.kind) {
      case 'tab-share': {
        const shared = tabs.find((c) => c.id === dialog.tabId);
        return shared ? (
          <>
            <ShareManager kind="tab" targetId={shared.id} targetName={shared.name} />
            <div className="flex justify-end">
              <Button variant="secondary" onClick={close}>
                {t('shares.close')}
              </Button>
            </div>
          </>
        ) : null;
      }
      case 'tab-new':
      case 'tab-edit': {
        const editing =
          dialog.kind === 'tab-edit' ? tabs.find((c) => c.id === dialog.tabId) : undefined;
        return (
          <TabForm
            tabs={tabs}
            {...(editing ? { tab: editing } : {})}
            onCancel={close}
            onSaved={(tabId) => {
              close();
              onSelectTab(tabId);
              toast(t('cockpit.tabSaved'));
            }}
            onDeleted={() => {
              close();
              onSelectTab(undefined);
              toast(t('cockpit.deleted'));
            }}
          />
        );
      }
      case 'group-new': {
        const target = tabs.find((c) => c.id === dialog.tabId);
        return target ? (
          <GroupForm
            tabs={tabs}
            tabId={target.id}
            onCancel={close}
            onSaved={() => {
              close();
              toast(t('cockpit.groupSaved'));
            }}
            onDeleted={close}
          />
        ) : null;
      }
      case 'group-edit': {
        const group = findGroup(dialog.groupId);
        const owner = group ? tabOfGroup(group) : undefined;
        return group && owner ? (
          <GroupForm
            tabs={tabs}
            tabId={owner.id}
            group={group}
            onCancel={close}
            onSaved={() => {
              close();
              toast(t('cockpit.groupSaved'));
            }}
            onDeleted={() => {
              close();
              toast(t('cockpit.deleted'));
            }}
          />
        ) : null;
      }
      case 'link-add':
        return (
          <AddLinkForm
            groupId={dialog.groupId}
            onCancel={close}
            onSaved={() => {
              close();
              toast(t('cockpit.linkAdded'));
            }}
          />
        );
      case 'link-edit':
        return (
          <EditLinkBookmark
            bookmarkId={dialog.bookmarkId}
            onCancel={close}
            onSaved={() => {
              close();
              toast(t('bookmarks.saved'));
            }}
          />
        );
      case 'link-move':
        return (
          <MoveLinkForm
            tabs={tabs}
            itemId={dialog.itemId}
            groupId={dialog.groupId}
            onCancel={close}
            onDone={close}
          />
        );
      case 'from-collections':
        return (
          <FromCollectionsForm
            onCancel={close}
            onCreated={(result) => {
              close();
              if (result.firstTabId) onSelectTab(result.firstTabId);
              toast(
                t('cockpit.fromCollectionsResult', {
                  tabs: t('cockpit.countTabs', { count: result.tabsCreated }),
                  groups: t('cockpit.countGroups', { count: result.groupsCreated }),
                  links: t('cockpit.countLinks', { count: result.itemsCreated }),
                }),
              );
            }}
          />
        );
      default:
        return null;
    }
  })();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {/* Phones: heading on its own row, the compact actions fit in one row below. */}
        <div className="w-full md:mr-auto md:w-auto">
          <div className="flex items-center gap-2">
            <h1 className="text-3xl md:text-[2.25rem]">{t('pages.cockpit.title')}</h1>
            <HelpButton topic="cockpit" label={t('pages.cockpit.title')} />
          </div>
          <CockpitGreeting />
        </div>
        {/* Computers: the actions side by side; phones: one menu, so the links start sooner. */}
        <div className="hidden md:contents">
          {tab ? (
            <>
              <Button
                variant="secondary"
                className="px-3 py-1.5 md:px-4 md:py-2"
                onClick={() => {
                  setDialog({ kind: 'group-new', tabId: tab.id });
                }}
              >
                {t('cockpit.newGroup')}
              </Button>
              <Button
                variant="secondary"
                className="px-3 py-1.5 md:px-4 md:py-2"
                aria-label={t('cockpit.editTabLabel', { name: tab.name })}
                onClick={() => {
                  setDialog({ kind: 'tab-edit', tabId: tab.id });
                }}
              >
                {t('cockpit.editTab')}
              </Button>
              <Button
                variant="secondary"
                className="px-3 py-1.5 md:px-4 md:py-2"
                aria-label={t('shares.shareTabLabel', { name: tab.name })}
                onClick={() => {
                  setDialog({ kind: 'tab-share', tabId: tab.id });
                }}
              >
                {t('shares.share')}
              </Button>
            </>
          ) : null}
          {/* The welcome screen offers this as "Start empty" already. */}
          {brandNew ? null : (
            <Button
              variant="secondary"
              className="px-3 py-1.5 md:px-4 md:py-2"
              onClick={() => {
                setDialog({ kind: 'tab-new' });
              }}
            >
              {t('cockpit.newTab')}
            </Button>
          )}
        </div>
        {brandNew ? null : (
          <div className="md:hidden">
            <Menu label={t('cockpit.toolbarMenu')} align="start" buttonClassName={TOOLBAR_MENU}>
              {(closeMenu) => (
                <>
                  {tab ? (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className={MENU_ITEM}
                        onClick={() => {
                          closeMenu();
                          setDialog({ kind: 'group-new', tabId: tab.id });
                        }}
                      >
                        {t('cockpit.newGroup')}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className={MENU_ITEM}
                        onClick={() => {
                          closeMenu();
                          setDialog({ kind: 'tab-edit', tabId: tab.id });
                        }}
                      >
                        {t('cockpit.editTab')}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className={MENU_ITEM}
                        onClick={() => {
                          closeMenu();
                          setDialog({ kind: 'tab-share', tabId: tab.id });
                        }}
                      >
                        {t('shares.share')}
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    className={MENU_ITEM}
                    onClick={() => {
                      closeMenu();
                      setDialog({ kind: 'tab-new' });
                    }}
                  >
                    {t('cockpit.newTab')}
                  </button>
                </>
              )}
            </Menu>
          </div>
        )}
      </div>

      {tabs.some((candidate) => candidate.groups.length > 0) ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={filterId} className="sr-only">
            {t('cockpit.filterLabel')}
          </label>
          <input
            ref={filterRef}
            id={filterId}
            type="search"
            value={filter}
            // Touch screens have no F key to press.
            placeholder={t(
              coarsePointer() ? 'cockpit.filterPlaceholderTouch' : 'cockpit.filterPlaceholder',
            )}
            aria-describedby={filterHintId}
            onChange={(event) => {
              setFilter(event.target.value);
            }}
            onKeyDown={onFilterKeyDown}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm md:max-w-sm"
          />
          <p id={filterHintId} className="sr-only">
            {t('cockpit.filterHint')}
          </p>
          {words.length > 0 ? (
            <p role="status" className="text-sm text-muted">
              {t('cockpit.filterCount', { count: here })}
              {elsewhere > 0 ? ` · ${t('cockpit.filterOther', { count: elsewhere })}` : ''}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_40rem]">
          {tab ? (
            <CockpitBoard
              tabs={tabs}
              tab={tab}
              onSelectTab={onSelectTab}
              emptyTabText={t('cockpit.emptyTab')}
              filter={words}
              noMatches={
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-8 text-center">
                  <p className="text-muted">
                    {otherTabs.length > 0
                      ? t('cockpit.filterNone')
                      : t('cockpit.filterNoneAnywhere', { q: filter.trim() })}
                  </p>
                  {otherTabs.length > 0 ? (
                    <div className="flex flex-wrap justify-center gap-2">
                      {otherTabs.map((other) => (
                        <Button
                          key={other.id}
                          variant="secondary"
                          className="px-3 py-1.5"
                          onClick={() => {
                            onSelectTab(other.id);
                          }}
                        >
                          {t('cockpit.filterJump', {
                            name: other.name,
                            count: counts.get(other.id) ?? 0,
                          })}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </div>
              }
              onAddLink={(g) => {
                setDialog({ kind: 'link-add', groupId: g.id });
              }}
              onEditGroup={(g) => {
                setDialog({ kind: 'group-edit', groupId: g.id });
              }}
              onEditLink={(item) => {
                setDialog({ kind: 'link-edit', bookmarkId: item.bookmark.id });
              }}
              onMoveLink={(item, g) => {
                setDialog({
                  kind: 'link-move',
                  itemId: item.id,
                  groupId: g.id,
                  title: item.bookmark.title || item.bookmark.url,
                });
              }}
            />
          ) : brandNew ? (
            <CockpitWelcome
              onNewTab={() => {
                setDialog({ kind: 'tab-new' });
              }}
            />
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border p-8 text-center">
              <h2 className="text-lg font-semibold">{t('cockpit.emptyTitle')}</h2>
              <p className="max-w-prose text-muted">{t('cockpit.emptyText')}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {/* After an import, building from its folders is the usual next step. */}
                {collections.data && collections.data.length > 0 ? (
                  <Button
                    onClick={() => {
                      setDialog({ kind: 'from-collections' });
                    }}
                  >
                    {t('cockpit.fromCollections')}
                  </Button>
                ) : null}
                <Button
                  variant={
                    collections.data && collections.data.length > 0 ? 'secondary' : 'primary'
                  }
                  onClick={() => {
                    setDialog({ kind: 'tab-new' });
                  }}
                >
                  {t('cockpit.newTab')}
                </Button>
                {collections.data && collections.data.length > 0 ? null : (
                  // Nothing saved yet: most people start by bringing their browser bookmarks.
                  <Link
                    to="/settings"
                    search={{ section: 'data' }}
                    className="inline-flex min-h-11 items-center rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-muted"
                  >
                    {t('cockpit.importBookmarks')}
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
        {/* Rediscovering next to the cockpit on wide screens (docs/DESIGN.md); takes no room
            while it has nothing to show (the groups need it, e.g. right after an import). */}
        <CockpitAside className="hidden min-w-0 flex-[1_1_18.75rem] flex-col gap-5 lg:not-empty:flex" />
      </div>

      <Dialog open={dialog !== null} onClose={close} title={dialogTitle}>
        {dialogContent}
      </Dialog>
    </div>
  );
}
