import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { EmptyPage } from '../../components/EmptyPage.js';

export const Route = createFileRoute('/_app/library')({ component: LibraryPage });

function LibraryPage() {
  const { t } = useTranslation();
  return <EmptyPage title={t('pages.library.title')} text={t('pages.library.empty')} />;
}
