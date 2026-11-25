import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import type { LibraryView } from '../../api/bookmarks.js';
import { BookmarkList } from '../../components/BookmarkList.js';
import { SearchHelp } from '../../components/SearchHelp.js';

export const Route = createFileRoute('/_app/library')({
  // Search and view live in the URL: shareable, bookmarkable, back/forward work.
  validateSearch: z.object({
    q: z.string().max(1000).optional().catch(undefined),
    view: z.enum(['catalog']).optional().catch(undefined),
  }),
  component: LibraryPage,
});

function LibraryPage() {
  const { t } = useTranslation();
  const { q = '', view: viewParam } = Route.useSearch();
  const searching = q.trim() !== '';
  const view: LibraryView = viewParam ?? 'library';
  const tabClass =
    'rounded-md px-3 py-1.5 text-sm font-medium hover:bg-bg aria-[current=page]:bg-accent aria-[current=page]:text-accent-fg';
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">
        {searching
          ? t('search.resultsTitle')
          : view === 'catalog'
            ? t('catalog.catalogTitle')
            : t('pages.library.title')}
      </h1>
      {searching ? (
        <SearchHelp />
      ) : (
        <nav aria-label={t('catalog.viewsLabel')}>
          <ul className="inline-flex gap-1 rounded-lg border border-border bg-surface p-1">
            <li>
              <Link
                to="/library"
                search={{ view: undefined }}
                className={tabClass}
                // Active only without ?view=catalog (an empty search would match any URL).
                activeOptions={{ includeSearch: true, explicitUndefined: true }}
              >
                {t('catalog.library')}
              </Link>
            </li>
            <li>
              <Link
                to="/library"
                search={{ view: 'catalog' }}
                className={tabClass}
                activeOptions={{ includeSearch: true }}
              >
                {t('catalog.catalog')}
              </Link>
            </li>
          </ul>
        </nav>
      )}
      <BookmarkList
        emptyText={view === 'catalog' ? t('catalog.emptyCatalog') : t('pages.library.empty')}
        q={q}
        view={view}
      />
    </div>
  );
}
