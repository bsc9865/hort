import type { DashboardGroup } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collectionsQuery } from '../../api/collections.js';
import { dashboardQuery } from '../../api/dashboard.js';
import { Button } from '../Button.js';
import { Dialog } from '../Dialog.js';
import { ErrorAlert } from '../ErrorAlert.js';
import { ShareManager } from '../ShareManager.js';
import { useToast } from '../Toast.js';
import { AddLinkForm } from './AddLinkForm.js';
import { CockpitBoard } from './CockpitBoard.js';
import { FromCollectionsForm } from './FromCollectionsForm.js';
import { GroupForm } from './GroupForm.js';
import { TabForm } from './TabForm.js';

type DialogState =
  | { kind: 'tab-new' }
  | { kind: 'tab-edit'; tabId: string }
  | { kind: 'group-new'; tabId: string }
  | { kind: 'group-edit'; groupId: string }
  | { kind: 'link-add'; groupId: string }
  | { kind: 'from-collections' }
  | { kind: 'tab-share'; tabId: string }
  | null;

interface CockpitProps {
  /** Tab id from the URL; falls back to the first tab. */
  selectedTabId: string | undefined;
  onSelectTab: (tabId: string | undefined) => void;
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
        {/* Phones: heading on its own row, the compact actions fit in one row below. */}
        <h1 className="w-full text-2xl font-semibold md:mr-auto md:w-auto">
          {t('pages.cockpit.title')}
        </h1>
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
        <Button
          variant="secondary"
          className="px-3 py-1.5 md:px-4 md:py-2"
          onClick={() => {
            setDialog({ kind: 'tab-new' });
          }}
        >
          {t('cockpit.newTab')}
        </Button>
      </div>

      {tab ? (
        <CockpitBoard
          tabs={tabs}
          tab={tab}
          onSelectTab={onSelectTab}
          emptyTabText={t('cockpit.emptyTab')}
          onAddLink={(g) => {
            setDialog({ kind: 'link-add', groupId: g.id });
          }}
          onEditGroup={(g) => {
            setDialog({ kind: 'group-edit', groupId: g.id });
          }}
        />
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
