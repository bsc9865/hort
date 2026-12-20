import type { ReaderResponse, UpdateUserSettingsRequest, UserSettings } from '@hort/shared';
import {
  READER_FONT_SIZE_MAX,
  READER_FONT_SIZE_MIN,
  READER_FONTS,
  READER_THEMES,
  READER_WIDTHS,
} from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState } from 'react';
import { useFloating } from '../lib/use-floating.js';
import { useTranslation } from 'react-i18next';
import { readerQuery, saveProgress } from '../api/archive.js';
import { meQuery } from '../api/auth.js';
import { bookmarkKeys, updateBookmark } from '../api/bookmarks.js';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { ApiRequestError } from '../api/client.js';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { MoreIcon } from '../components/icons.js';
import { guideLang } from '../help/sources.js';
import { HELP_TOPICS } from '../help/topics.js';
import { Menu, MENU_ITEM } from '../components/Menu.js';
import { HighlightedArticle } from '../components/HighlightedArticle.js';
import { highlightsQuery } from '../api/highlights.js';
import { useHotkey } from '../lib/hotkeys.js';
import { offlineEnabled } from '../lib/offline.js';

/** Distraction-free reader view of an archived article (ADR 0033). */
export const Route = createFileRoute('/read/$bookmarkId')({
  beforeLoad: async ({ context, location }) => {
    let user;
    try {
      user = await context.queryClient.query({ ...meQuery, staleTime: 'static' });
    } catch (error) {
      // Offline with articles kept on this device (ADR 0079): the reader shows the kept copy.
      if (error instanceof ApiRequestError && error.code === 'NETWORK' && offlineEnabled()) return;
      throw error;
    }
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
  },
  component: ReaderPage,
});

type Typography = Pick<
  UserSettings,
  'readerFont' | 'readerFontSize' | 'readerWidth' | 'readerTheme'
>;
const DEFAULTS: Typography = {
  readerFont: 'serif',
  readerFontSize: 19,
  readerWidth: 'medium',
  readerTheme: 'auto',
};
const WIDTH_CLASS = { narrow: 'max-w-[34rem]', medium: 'max-w-[42rem]', wide: 'max-w-[54rem]' };
const FONT_CLASS = { serif: 'reader-serif', sans: 'reader-sans', mono: 'reader-mono' };
const THEME_CLASS = { auto: '', light: 'reader-light', sepia: 'reader-sepia', dark: 'reader-dark' };
/** Scrolled this far counts as finished. */
const FINISHED = 0.97;
const SAVE_EVERY_MS = 2000;

const scrollProgress = () => {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max <= 0 ? 1 : Math.min(1, Math.max(0, window.scrollY / max));
};

function ReaderPage() {
  const { t } = useTranslation();
  const { bookmarkId } = Route.useParams();
  const reader = useQuery(readerQuery(bookmarkId));
  const missing = reader.error instanceof ApiRequestError && reader.error.code === 'NOT_FOUND';

  useEffect(() => {
    document.title = `${reader.data?.title ?? t('reader.title')} – ${t('app.name')}`;
  }, [reader.data?.title, t]);

  if (reader.data) return <Reader bookmarkId={bookmarkId} data={reader.data} />;
  return (
    <main id="main" className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">{t('reader.title')}</h1>
      {reader.isPending ? <p className="text-muted">{t('common.loading')}</p> : null}
      {missing ? (
        <>
          <p>{t('reader.notAvailable')}</p>
          <p className="text-sm text-muted">{t('reader.notAvailableHint')}</p>
          <Link
            to="/archive/$bookmarkId"
            params={{ bookmarkId }}
            className="self-start text-accent underline"
          >
            {t('reader.toArchive')}
          </Link>
        </>
      ) : (
        <ErrorAlert error={reader.error} />
      )}
    </main>
  );
}

function Reader({ bookmarkId, data }: { bookmarkId: string; data: ReaderResponse }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery(settingsQuery);
  const [typography, setTypography] = useState<Partial<Typography>>({});
  const view: Typography = { ...DEFAULTS, ...settings.data, ...typography };
  const [panel, setPanel] = useState(false);
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const highlightCount = useQuery(highlightsQuery(bookmarkId)).data?.length ?? 0;
  const panelId = useId();
  const [progress, setProgress] = useState(data.progress);
  const [readState, setReadState] = useState(data.readState);
  const [announce, setAnnounce] = useState('');
  const saved = useRef(data.progress);
  const latest = useRef(data.progress);

  const saveSetting = useMutation({
    mutationFn: (changes: UpdateUserSettingsRequest) => updateSettings(changes),
    onSuccess: (next) => {
      queryClient.setQueryData(settingsKeys.all, next);
    },
  });
  const change = (changes: Partial<Typography>) => {
    setTypography((current) => ({ ...current, ...changes }));
    saveSetting.mutate(changes);
  };
  const setRead = useMutation({
    mutationFn: (state: 'read' | 'unread' | 'reading') =>
      updateBookmark(bookmarkId, { readState: state }),
    onSuccess: async (bookmark) => {
      setReadState(bookmark.readState);
      await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
    },
  });

  // Back to where reading stopped (not for the very start or end).
  useEffect(() => {
    if (data.progress > 0.02 && data.progress < FINISHED) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, data.progress * max);
    }
  }, [data.progress]);

  // Track the position; save it every few seconds and when the page is hidden.
  useEffect(() => {
    const onScroll = () => {
      const value = scrollProgress();
      latest.current = value;
      setProgress(value);
    };
    const flush = (keepalive: boolean) => {
      if (Math.abs(latest.current - saved.current) < 0.01) return;
      saved.current = latest.current;
      void saveProgress(bookmarkId, Math.round(latest.current * 1000) / 1000, keepalive).catch(
        () => undefined, // Next save tries again; reading must never be interrupted by this.
      );
    };
    const timer = window.setInterval(() => {
      flush(false);
    }, SAVE_EVERY_MS);
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush(true);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onHide);
      flush(true);
    };
  }, [bookmarkId]);

  // Reaching the end marks the bookmark as read (once).
  const finished = progress >= FINISHED;
  // Only once per visit, so "mark as unread" at the end is not undone right away.
  const [autoMarked, setAutoMarked] = useState(false);
  const { mutate: markRead, isPending: marking } = setRead;
  useEffect(() => {
    if (!finished || readState === 'read' || autoMarked || marking) return;
    markRead('read', {
      onSuccess: () => {
        setAutoMarked(true);
        setAnnounce(t('reader.finished'));
      },
    });
  }, [finished, readState, autoMarked, marking, markRead, t]);

  // Escape closes the display panel and returns focus to its button (native listener).
  const panelButton = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useFloating(panel, panelButton, panelRef);
  useEffect(() => {
    if (!panel) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPanel(false);
      panelButton.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [panel]);
  useHotkey('+', () => {
    change({ readerFontSize: Math.min(READER_FONT_SIZE_MAX, view.readerFontSize + 1) });
  });
  useHotkey('-', () => {
    change({ readerFontSize: Math.max(READER_FONT_SIZE_MIN, view.readerFontSize - 1) });
  });

  const date = data.archivedAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
        new Date(data.archivedAt),
      )
    : null;
  const percent = Math.round(progress * 100);
  const radio = 'rounded-md px-2.5 py-1 text-sm aria-checked:bg-accent aria-checked:text-accent-fg';

  return (
    <div className={`reader min-h-screen ${THEME_CLASS[view.readerTheme]}`}>
      <div
        role="progressbar"
        aria-label={t('reader.progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="fixed inset-x-0 top-0 z-30 h-1 bg-transparent"
      >
        <div className="reader-bar h-full bg-accent" style={{ width: `${String(percent)}%` }} />
      </div>
      <header className="reader-chrome sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-sm md:px-8">
        <Link
          to="/library"
          className="inline-flex min-h-11 items-center rounded-md px-3 hover:bg-surface-muted"
        >
          ← {t('reader.back')}
        </Link>
        <span className="mr-auto" />
        <a
          href={data.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-md bg-fg px-4 font-semibold text-bg"
        >
          {t('reader.original')}
        </a>
        <button
          type="button"
          aria-expanded={highlightsOpen}
          onClick={() => {
            setHighlightsOpen(!highlightsOpen);
          }}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-3"
        >
          {t('highlights.panel', { count: highlightCount })}
        </button>
        <div className="relative">
          <button
            ref={panelButton}
            type="button"
            aria-expanded={panel}
            aria-controls={panelId}
            onClick={() => {
              setPanel(!panel);
            }}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-3"
          >
            <span aria-hidden="true" className="mr-1.5">
              Aa
            </span>
            {t('reader.settings')}
          </button>
          <div
            ref={panelRef}
            id={panelId}
            hidden={!panel}
            role="group"
            aria-label={t('reader.settingsLabel')}
            className="reader-chrome absolute top-full right-0 z-30 mt-2 flex w-72 flex-col gap-3 rounded-xl border p-4 shadow-lg"
          >
            <Choice
              label={t('reader.font')}
              options={READER_FONTS.map((font) => ({
                value: font,
                label: t(`reader.fonts.${font}`),
              }))}
              value={view.readerFont}
              className={radio}
              onChange={(readerFont) => {
                change({ readerFont });
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{t('reader.size')}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={view.readerFontSize <= READER_FONT_SIZE_MIN}
                  onClick={() => {
                    change({ readerFontSize: view.readerFontSize - 1 });
                  }}
                  className="size-8 rounded-md border"
                >
                  <span aria-hidden="true">A−</span>
                  <span className="sr-only">{t('reader.smaller')}</span>
                </button>
                <span className="w-12 text-center text-sm tabular-nums">
                  {t('reader.sizeValue', { size: view.readerFontSize })}
                </span>
                <button
                  type="button"
                  disabled={view.readerFontSize >= READER_FONT_SIZE_MAX}
                  onClick={() => {
                    change({ readerFontSize: view.readerFontSize + 1 });
                  }}
                  className="size-8 rounded-md border"
                >
                  <span aria-hidden="true">A+</span>
                  <span className="sr-only">{t('reader.larger')}</span>
                </button>
              </div>
            </div>
            <Choice
              label={t('reader.width')}
              options={READER_WIDTHS.map((width) => ({
                value: width,
                label: t(`reader.widths.${width}`),
              }))}
              value={view.readerWidth}
              className={radio}
              onChange={(readerWidth) => {
                change({ readerWidth });
              }}
            />
            <Choice
              label={t('reader.theme')}
              options={READER_THEMES.map((theme) => ({
                value: theme,
                label: t(`reader.themes.${theme}`),
              }))}
              value={view.readerTheme}
              className={radio}
              onChange={(readerTheme) => {
                change({ readerTheme });
              }}
            />
            <ErrorAlert error={saveSetting.error} />
          </div>
        </div>
        {/* Rarer actions in a menu: the bar fits a phone (it overflowed with every button). */}
        <Menu
          label={t('reader.moreActions')}
          button={<MoreIcon />}
          buttonClassName="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border"
        >
          {(close) => (
            <>
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM}
                disabled={setRead.isPending}
                onClick={() => {
                  close();
                  const next = readState === 'read' ? 'unread' : 'read';
                  setRead.mutate(next);
                  setAnnounce(next === 'read' ? t('reader.markedRead') : t('reader.markedUnread'));
                }}
              >
                {readState === 'read' ? t('reader.markUnread') : t('reader.markRead')}
              </button>
              {/* For e-readers (ADR 0096): the session cookie authorizes the download. */}
              <a
                role="menuitem"
                href={`/api/bookmarks/${bookmarkId}/epub`}
                download
                className={MENU_ITEM}
                onClick={() => {
                  close();
                }}
              >
                {t('reader.epub')}
              </a>
              <Link
                role="menuitem"
                to="/help"
                search={{ section: HELP_TOPICS.reader.section[guideLang(i18n.resolvedLanguage)] }}
                className={MENU_ITEM}
                onClick={() => {
                  close();
                }}
              >
                {t('help.about', { topic: t('reader.title') })}
              </Link>
            </>
          )}
        </Menu>
      </header>

      <main
        id="main"
        lang={data.lang ?? undefined}
        className={`mx-auto px-5 pt-10 pb-24 ${WIDTH_CLASS[view.readerWidth]} ${FONT_CLASS[view.readerFont]}`}
        style={{ fontSize: `${String(view.readerFontSize)}px` }}
      >
        <h1 className="reader-title mb-3 font-bold break-words">{data.title}</h1>
        <p className="reader-meta mb-8 text-[0.8em]">
          {[
            data.byline,
            t('reader.minutes', { count: data.minutes }),
            date ? t('reader.archivedOn', { date }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <ErrorAlert error={setRead.error} />
        {/* Sanitized on the server against an allowlist (ADR 0033); the app's CSP blocks inline scripts as well. */}
        <HighlightedArticle
          bookmarkId={bookmarkId}
          html={data.html}
          panelOpen={highlightsOpen}
          onPanelChange={setHighlightsOpen}
          onAnnounce={setAnnounce}
        />
        <p role="status" className="reader-meta mt-12 text-[0.8em]">
          {announce}
        </p>
      </main>
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  className,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  className: string;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <span id={id} className="text-sm font-medium">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            onClick={() => {
              onChange(option.value);
            }}
            className={className}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
