import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { EmptyPage } from '../../components/EmptyPage.js';

export const Route = createFileRoute('/_app/')({ component: CockpitPage });

function CockpitPage() {
  const { t } = useTranslation();
  return <EmptyPage title={t('pages.cockpit.title')} text={t('pages.cockpit.empty')} />;
}
