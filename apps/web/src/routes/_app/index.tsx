import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { dueCountQuery } from '../../api/rediscover.js';
import { Cockpit } from '../../components/cockpit/Cockpit.js';

export const Route = createFileRoute('/_app/')({
  // The selected tab lives in the URL so tabs can be bookmarked (and used as new-tab page).
  validateSearch: z.object({
    tab: z.string().optional().catch(undefined),
    /** Opens "create from collections" (after an import, from the command palette). */
    create: z.enum(['from-collections']).optional().catch(undefined),
  }),
  component: CockpitPage,
});

function CockpitPage() {
  const { tab, create } = Route.useSearch();
  const navigate = useNavigate({ from: '/' });
  const selectTab = useCallback(
    (tabId: string | undefined) => {
      void navigate({ search: tabId ? { tab: tabId } : {}, replace: true });
    },
    [navigate],
  );
  const dialogClosed = useCallback(() => {
    void navigate({ search: (prev) => ({ ...prev, create: undefined }), replace: true });
  }, [navigate]);
  return (
    <>
      <DueReminders />
      {/* A new ?create= opens the dialog: the cockpit starts over with it open. */}
      <Cockpit
        key={create ?? 'cockpit'}
        selectedTabId={tab}
        onSelectTab={selectTab}
        openFromCollections={create === 'from-collections'}
        onDialogClosed={dialogClosed}
      />
    </>
  );
}

/** A quiet hint when reminders are due (ADR 0051); nothing otherwise. */
function DueReminders() {
  const { t } = useTranslation();
  const due = useQuery(dueCountQuery).data ?? 0;
  if (due === 0) return null;
  return (
    <p className="mb-4 rounded-lg border border-accent bg-surface px-4 py-2 text-sm" role="status">
      {t('rediscover.dueHint', { count: due })}{' '}
      <Link to="/rediscover" className="font-medium underline">
        {t('rediscover.dueHintLink')}
      </Link>
    </p>
  );
}
