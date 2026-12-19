import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { meQuery } from '../../api/auth.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { GuideContent, sectionAnchor } from '../../help/GuideContent.js';
import { chapterOf, searchGuide, type GuideSection } from '../../help/guide.js';
import { guideLang, useGuide } from '../../help/sources.js';
import { startTour } from '../../lib/tour.js';

export const Route = createFileRoute('/_app/help')({
  validateSearch: z.object({
    doc: z.enum(['user', 'admin']).optional().catch(undefined),
    lang: z.enum(['en', 'de']).optional().catch(undefined),
    section: z.string().max(200).optional().catch(undefined),
    q: z.string().max(200).optional().catch(undefined),
  }),
  component: HelpPage,
});

const tocLink =
  'block rounded-md px-3 py-1.5 text-sm text-fg-secondary hover:bg-surface-muted aria-[current=true]:bg-accent-soft aria-[current=true]:font-semibold aria-[current=true]:text-accent-ink';

/** The user and administrator guides inside the app (ADR 0104). */
function HelpPage() {
  const { t, i18n } = useTranslation();
  const { data: user } = useSuspenseQuery(meQuery);
  const isAdmin = user?.role === 'admin';
  const search = Route.useSearch();
  const navigate = useNavigate({ from: '/help' });
  const doc = search.doc === 'admin' && isAdmin ? 'admin' : 'user';
  const lang = search.lang ?? guideLang(i18n.resolvedLanguage);
  const guide = useGuide(doc, lang);

  const chapters = useMemo(
    () => guide.data?.sections.filter((section) => section.level === 2) ?? [],
    [guide.data],
  );
  const shown: GuideSection[] = useMemo(
    () => (guide.data && search.section ? chapterOf(guide.data, search.section) : []),
    [guide.data, search.section],
  );
  const currentChapter = shown[0]?.chapter;
  const hits = useMemo(
    () => (guide.data && search.q ? searchGuide(guide.data, search.q) : null),
    [guide.data, search.q],
  );

  // Jump to the section (a chapter starts at the top of the page).
  useEffect(() => {
    if (!search.section || shown.length === 0) return;
    const element = document.getElementById(sectionAnchor(search.section));
    if (element && shown[0]?.id !== search.section) element.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }, [search.section, shown]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-semibold">{t('help.title')}</h1>
        <div className="flex flex-wrap items-center gap-3">
          {isAdmin ? (
            <div
              role="group"
              aria-label={t('help.guides')}
              className="flex gap-1 rounded-full bg-surface-muted p-1"
            >
              {(['user', 'admin'] as const).map((kind) => (
                <Link
                  key={kind}
                  to="/help"
                  search={{ doc: kind, lang }}
                  aria-current={doc === kind ? 'page' : undefined}
                  className="rounded-full px-4 py-1.5 text-sm text-fg-secondary aria-[current=page]:bg-surface aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                >
                  {t(`help.${kind}`)}
                </Link>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            onClick={startTour}
            className="rounded-full border border-border bg-surface px-4 py-1.5 text-sm font-medium hover:bg-surface-muted"
          >
            {t('help.startTour')}
          </button>
          {/* Keyed by the query in the address, so Back shows the words searched then. */}
          <HelpSearch
            key={search.q ?? ''}
            initial={search.q ?? ''}
            onSearch={(q) => {
              void navigate({ search: { doc, lang, ...(q ? { q } : {}) } });
            }}
          />
        </div>
      </div>

      <ErrorAlert error={guide.error} />
      {guide.data ? (
        <div className="grid gap-8 md:grid-cols-[16rem_minmax(0,1fr)]">
          <nav aria-label={t('help.contents')} className="md:sticky md:top-6 md:self-start">
            <details className="md:hidden" open={!search.section && !search.q}>
              <summary className="cursor-pointer py-2 font-semibold">{t('help.contents')}</summary>
              <Toc chapters={chapters} current={currentChapter} doc={doc} lang={lang} />
            </details>
            <div className="hidden md:block">
              <p className="px-3 pb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                {t('help.contents')}
              </p>
              <Toc chapters={chapters} current={currentChapter} doc={doc} lang={lang} />
            </div>
          </nav>

          <article className="min-w-0 max-w-3xl">
            {hits ? (
              <section aria-labelledby="help-results" className="flex flex-col gap-4">
                <h2 id="help-results" className="text-xl font-semibold">
                  {t('help.results', { count: hits.length, query: search.q })}
                </h2>
                {hits.length === 0 ? <p className="text-muted">{t('help.noResults')}</p> : null}
                <ul className="flex flex-col gap-3">
                  {hits.map(({ section, excerpt }) => {
                    const chapter = chapters.find((item) => item.id === section.chapter);
                    return (
                      <li
                        key={section.id}
                        className="rounded-xl border border-border bg-surface p-4"
                      >
                        <Link
                          to="/help"
                          search={{ doc, lang, section: section.id }}
                          className="font-semibold text-accent-ink underline"
                        >
                          {section.title}
                        </Link>
                        {chapter && chapter.id !== section.id ? (
                          <p className="text-xs text-muted">{chapter.title}</p>
                        ) : null}
                        <p className="mt-1 text-sm text-fg-secondary">{excerpt}</p>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : shown.length > 0 ? (
              <GuideContent sections={shown} doc={doc} lang={lang} isAdmin={isAdmin} />
            ) : (
              <div className="flex flex-col gap-6">
                <GuideContent
                  sections={[]}
                  intro={guide.data.intro}
                  doc={doc}
                  lang={lang}
                  isAdmin={isAdmin}
                />
                <ol className="grid gap-3 sm:grid-cols-2">
                  {chapters.map((chapter) => (
                    <li key={chapter.id}>
                      <Link
                        to="/help"
                        search={{ doc, lang, section: chapter.id }}
                        className="block h-full rounded-xl border border-border bg-surface p-4 font-medium hover:border-accent"
                      >
                        {chapter.title}
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </article>
        </div>
      ) : (
        <p role="status" className="text-muted">
          {t('help.loading')}
        </p>
      )}
    </div>
  );
}

function Toc({
  chapters,
  current,
  doc,
  lang,
}: {
  chapters: GuideSection[];
  current: string | undefined;
  doc: 'user' | 'admin';
  lang: 'en' | 'de';
}) {
  return (
    <ol className="flex flex-col gap-0.5">
      {chapters.map((chapter) => (
        <li key={chapter.id}>
          <Link
            to="/help"
            search={{ doc, lang, section: chapter.id }}
            aria-current={chapter.id === current ? 'true' : undefined}
            className={tocLink}
          >
            {chapter.title}
          </Link>
        </li>
      ))}
    </ol>
  );
}

function HelpSearch({ initial, onSearch }: { initial: string; onSearch: (q: string) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [query, setQuery] = useState(initial);
  return (
    <form
      role="search"
      className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1 md:max-w-md"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(query.trim());
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t('help.searchLabel')}
      </label>
      <input
        id={id}
        type="search"
        value={query}
        placeholder={t('help.searchPlaceholder')}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        className="min-w-0 flex-1 rounded-full border border-border bg-surface px-4 py-2 text-sm"
      />
    </form>
  );
}
