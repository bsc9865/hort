import { parseQuery } from '@hort/search';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { api, unwrap } from '../api/client.js';
import { collectionsQuery } from '../api/collections.js';
import { allTagsQuery } from '../api/tags.js';
import { tagQuery } from './BookmarkList.js';

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * One search for everything (ADR 0091): above the bookmark results, the collections, tags and
 * highlights whose names or text match the search words – each a way to go on from there.
 */
export function SearchAlso({ q }: { q: string }) {
  const { t } = useTranslation();
  const words = parseQuery(q)
    .terms.filter((term) => !term.negated)
    .map((term) => fold(term.value))
    .filter((word) => word.length >= 2);
  const text = words.join(' ');
  const collections = useQuery(collectionsQuery).data ?? [];
  const tags = useQuery({ ...allTagsQuery, enabled: words.length > 0 }).data ?? [];
  const highlights = useQuery({
    queryKey: ['search-also-highlights', text],
    queryFn: async ({ signal }) =>
      (await unwrap(api.GET('/highlights', { params: { query: { q: text, limit: 3 } }, signal })))
        .items,
    enabled: words.length > 0,
    staleTime: 30 * 1000,
  });
  if (words.length === 0) return null;
  const matches = (name: string) => words.every((word) => fold(name).includes(word));
  const foundCollections = collections.filter((c) => matches(c.name)).slice(0, 5);
  const foundTags = tags.filter((tag) => matches(tag.name)).slice(0, 8);
  const foundHighlights = highlights.data ?? [];
  if (foundCollections.length + foundTags.length + foundHighlights.length === 0) return null;
  const chip =
    'inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-sm hover:bg-surface-muted';
  return (
    <section
      aria-label={t('search.also.label')}
      className="flex flex-col gap-2 rounded-xl border border-border bg-surface-muted/40 p-3 sm:gap-3 sm:p-4"
    >
      {foundCollections.length > 0 ? (
        <div // Phones: one sideways-scrolling row each, so the results start sooner.
          className="flex items-center gap-2 overflow-x-auto whitespace-nowrap [&>*]:shrink-0 sm:flex-wrap sm:overflow-visible sm:whitespace-normal"
        >
          <h3 className="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
            {t('search.also.collections')}
          </h3>
          {foundCollections.map((c) => (
            <Link key={c.id} to="/library" search={{ collection: c.id }} className={chip}>
              {c.icon ? <span aria-hidden="true">{c.icon}</span> : null}
              {c.path}
            </Link>
          ))}
        </div>
      ) : null}
      {foundTags.length > 0 ? (
        <div // Phones: one sideways-scrolling row each, so the results start sooner.
          className="flex items-center gap-2 overflow-x-auto whitespace-nowrap [&>*]:shrink-0 sm:flex-wrap sm:overflow-visible sm:whitespace-normal"
        >
          <h3 className="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
            {t('search.also.tags')}
          </h3>
          {foundTags.map((tag) => (
            <Link key={tag.id} to="/library" search={{ q: tagQuery(tag.name) }} className={chip}>
              #{tag.name}
            </Link>
          ))}
        </div>
      ) : null}
      {foundHighlights.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
            {t('search.also.highlights')}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {foundHighlights.map((highlight) => (
              <li key={highlight.id} className="text-sm">
                <Link
                  to="/read/$bookmarkId"
                  params={{ bookmarkId: highlight.bookmark.id }}
                  className="hover:underline"
                >
                  {/* <q> puts the quotation marks of the page's language around it. */}
                  <q className="line-clamp-2 block italic">{highlight.text}</q>
                  <span className="block text-xs text-muted">{highlight.bookmark.title}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/highlights" className="self-start text-sm text-accent-ink underline">
            {t('search.also.allHighlights')}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
