import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BookmarkList } from '../../components/BookmarkList.js';

export const Route = createFileRoute('/_app/library')({ component: LibraryPage });

function LibraryPage() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('pages.library.title')}</h1>
      <BookmarkList emptyText={t('pages.library.empty')} />
    </div>
  );
}
