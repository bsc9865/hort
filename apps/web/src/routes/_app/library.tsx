import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { BookmarkList } from '../../components/BookmarkList.js';
import { SearchHelp } from '../../components/SearchHelp.js';

export const Route = createFileRoute('/_app/library')({
  // The search lives in the URL: shareable, bookmarkable, back/forward work.
  validateSearch: z.object({ q: z.string().max(1000).optional().catch(undefined) }),
  component: LibraryPage,
});

function LibraryPage() {
  const { t } = useTranslation();
  const { q = '' } = Route.useSearch();
  const searching = q.trim() !== '';
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">
        {searching ? t('search.resultsTitle') : t('pages.library.title')}
      </h1>
      {searching ? <SearchHelp /> : null}
      <BookmarkList emptyText={t('pages.library.empty')} q={q} />
    </div>
  );
}
