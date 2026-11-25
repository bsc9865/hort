import type { DashboardGroup, DashboardTab } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collectionsQuery, dashboardQuery } from '../../api/dashboard.js';
import { GRID_COLUMNS } from '../../lib/palette.js';
import { Button } from '../Button.js';
import { Dialog } from '../Dialog.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { useToast } from '../Toast.js';
import { AddLinkForm } from './AddLinkForm.js';
import { FromCollectionsForm } from './FromCollectionsForm.js';
import { GroupCard } from './GroupCard.js';
import { GroupForm } from './GroupForm.js';
import { TabBar, tabButtonId, tabPanelId } from './TabBar.js';
import { TabForm } from './TabForm.js';

type DialogState =
  | { kind: 'tab-new' }
  | { kind: 'tab-edit'; tabId: string }
  | { kind: 'group-new'; tabId: string }
  | { kind: 'group-edit'; groupId: string }
  | { kind: 'link-add'; groupId: string }
  | { kind: 'from-collections' }
  | null;

interface CockpitProps {
  /** Tab id from the URL; falls back to the first tab. */
  selectedTabId: string | undefined;
  onSelectTab: (tabId: string | undefined) => void;
}

/** Groups per column; groups in columns beyond the tab's count go to the last column. */
function columnsOf(tab: DashboardTab): DashboardGroup[][] {
  const columns: DashboardGroup[][] = Array.from({ length: tab.columns }, () => []);
  for (const group of tab.groups) columns[Math.min(group.column, tab.columns) - 1]?.push(group);
  return columns;
}

export function Cockpit({ selectedTabId, onSelectTab }: CockpitProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const dashboard = useQuery(dashboardQuery);
  const collections = useQuery({ ...collectionsQuery, enabled: dashboard.data?.tabs.length === 0 });
  const [dialog, setDialog] = useState<DialogState>(null);
  const close = useCallback(() => {
    setDialog(null);
  }, []);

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
      case 'from-collections':
        return t('cockpit.fromCollectionsTitle');
      default:
        return '';
    }
  })();

  const dialogContent = (() => {
    switch (dialog?.kind) {
      case 'tab-new':
      case 'tab-edit': {
        const editing =
          dialog.kind === 'tab-edit' ? tabs.find((c) => c.id === dialog.tabId) : undefined;
        return (
          <TabForm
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
            tabId={target.id}
            columns={target.columns}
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
            tabId={owner.id}
            columns={owner.columns}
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
      case 'from-collections':
        return (
          <FromCollectionsForm
            onCancel={close}
            onCreated={(result) => {
              close();
              if (result.firstTabId) onSelectTab(result.firstTabId);
              toast(
                t('cockpit.fromCollectionsResult', {
                  tabs: result.tabsCreated,
                  groups: result.groupsCreated,
                  links: result.itemsCreated,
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
        <h1 className="mr-auto text-2xl font-semibold">{t('pages.cockpit.title')}</h1>
        {tab ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setDialog({ kind: 'group-new', tabId: tab.id });
              }}
            >
              {t('cockpit.newGroup')}
            </Button>
            <Button
              variant="secondary"
              aria-label={t('cockpit.editTabLabel', { name: tab.name })}
              onClick={() => {
                setDialog({ kind: 'tab-edit', tabId: tab.id });
              }}
            >
              {t('cockpit.editTab')}
            </Button>
          </>
        ) : null}
        <Button
          variant="secondary"
          onClick={() => {
            setDialog({ kind: 'tab-new' });
          }}
        >
          {t('cockpit.newTab')}
        </Button>
      </div>

      {tab ? (
        <>
          <TabBar tabs={tabs} selectedId={tab.id} onSelect={onSelectTab} />
          <div role="tabpanel" id={tabPanelId(tab.id)} aria-labelledby={tabButtonId(tab.id)}>
            {tab.groups.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted">
                {t('cockpit.emptyTab')}
              </p>
            ) : (
              <div className={`grid gap-4 ${GRID_COLUMNS[tab.columns] ?? GRID_COLUMNS[3] ?? ''}`}>
                {columnsOf(tab).map((groups, index) => (
                  <div key={`column-${String(index + 1)}`} className="flex flex-col gap-4">
                    {groups.map((group) => (
                      <GroupCard
                        key={group.id}
                        group={group}
                        onAddLink={(g) => {
                          setDialog({ kind: 'link-add', groupId: g.id });
                        }}
                        onEdit={(g) => {
                          setDialog({ kind: 'group-edit', groupId: g.id });
                        }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border p-8 text-center">
          <h2 className="text-lg font-semibold">{t('cockpit.emptyTitle')}</h2>
          <p className="max-w-prose text-muted">{t('cockpit.emptyText')}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              onClick={() => {
                setDialog({ kind: 'tab-new' });
              }}
            >
              {t('cockpit.newTab')}
            </Button>
            {collections.data && collections.data.length > 0 ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setDialog({ kind: 'from-collections' });
                }}
              >
                {t('cockpit.fromCollections')}
              </Button>
            ) : null}
          </div>
        </div>
      )}

      <Dialog open={dialog !== null} onClose={close} title={dialogTitle}>
        {dialogContent}
      </Dialog>
    </div>
  );
}
