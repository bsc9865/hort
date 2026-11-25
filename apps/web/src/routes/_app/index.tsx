import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { z } from 'zod';
import { Cockpit } from '../../components/cockpit/Cockpit.js';

export const Route = createFileRoute('/_app/')({
  // The selected tab lives in the URL so tabs can be bookmarked (and used as new-tab page).
  validateSearch: z.object({ tab: z.string().optional().catch(undefined) }),
  component: CockpitPage,
});

function CockpitPage() {
  const { tab } = Route.useSearch();
  const navigate = useNavigate({ from: '/' });
  const selectTab = useCallback(
    (tabId: string | undefined) => {
      void navigate({ search: tabId ? { tab: tabId } : {}, replace: true });
    },
    [navigate],
  );
  return <Cockpit selectedTabId={tab} onSelectTab={selectTab} />;
}
