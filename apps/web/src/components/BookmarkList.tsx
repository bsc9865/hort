import { splitHighlight } from '@hort/search';
import {
  BULK_IDS_MAX,
  colorBucket,
  isEntryPageRedirect,
  tagKey,
  type Bookmark,
  type BookmarkSort,
  type BookmarkListResponse,
  type MatchKind,
  type SearchHighlight,
  type SearchMode,
  type TagColor,
} from '@hort/shared';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ApiRequestError, api, unwrap } from '../api/client.js';
import {
  bookmarkKeys,
  bookmarkListQuery,
  deleteForever,
  restoreBookmark,
  trashBookmark,
  updateBookmark,
  type LibraryView,
} from '../api/bookmarks.js';
import { aiStatusQuery } from '../api/ai.js';
import { collectionKeys } from '../api/collections.js';
import { dashboardKeys } from '../api/dashboard.js';
import { checkLink, linkCheckKeys } from '../api/link-checks.js';
import { useTagColors } from '../api/tags.js';
import { SuggestedTags } from './TagSuggestions.js';
import { PageChangedBadge } from './PageChanges.js';
import { SummaryBlock } from './SummaryBlock.js';
import { openTracking } from '../lib/opens.js';
import { fillImageColors } from '../lib/image-color.js';
import { isDue } from '../lib/reminder.js';
import { PALETTE_BG } from '../lib/palette.js';
import { Markdown } from '../lib/markdown.js';
import { FaviconTile, tintFor } from './FaviconTile.js';
import { hostname, siteLetter } from '../lib/url.js';
import { AddToCockpitForm, placeBookmark } from './AddToCockpitForm.js';
import { TrashActions } from './TrashActions.js';
import { BookmarkForm } from './BookmarkForm.js';
import { BulkBar } from './BulkBar.js';
import { Button } from './Button.js';
import { draggedIds, writeBookmarkDrag } from '../lib/bookmark-drag.js';
import { looserQuery } from '../lib/looser-query.js';
import { Dialog } from './Dialog.js';
import { ErrorAlert } from './ErrorAlert.js';
import { useToast } from './Toast.js';
import { ArchiveIcon, CockpitIcon, EditIcon, MoreIcon, TrashIcon } from './icons.js';
import { Menu, MENU_ITEM } from './Menu.js';

type ListData = InfiniteData<BookmarkListResponse, string | undefined>;

const displayTitle = (bookmark: Bookmark) => bookmark.title || hostname(bookmark.url);

/** Moves focus to the item after (or before) the removed one, or to the page heading. */
function focusNeighbour(items: Bookmark[], removedId: string) {
  const index = items.findIndex((b) => b.id === removedId);
  const neighbour = items[index + 1] ?? items[index - 1];
  requestAnimationFrame(() => {
    const target = neighbour
      ? document.querySelector<HTMLElement>(`[data-bookmark-id="${neighbour.id}"] a`)
      : document.querySelector<HTMLElement>('#main h1');
    if (target && !neighbour) target.tabIndex = -1;
    target?.focus();
  });
}

/** Things inside an entry that do something of their own when clicked. */
const OWN_CLICK =
  'a, button, input, select, textarea, label, summary, details, [role="button"], [role="menu"], [data-drag-handle]';

/**
 * Opens an entry's link (in a new tab, counted like a click on the title) when the click lands
 * on the entry itself – not on its buttons, tags or fields, and not while text is selected.
 */
function openFromEntry(event: MouseEvent<HTMLElement>) {
  const target = event.target as Element;
  if (target.closest(OWN_CLICK)) return;
  if ((window.getSelection()?.toString() ?? '') !== '') return;
  event.currentTarget.querySelector<HTMLAnchorElement>('a[data-bookmark-title]')?.click();
}

function Favicon({ bookmark }: { bookmark: Bookmark }) {
  return <FaviconTile url={bookmark.url} faviconUrl={bookmark.faviconUrl} title={bookmark.title} />;
}

/** Renders server-marked matches as <mark> – plain text only, never HTML. */
function Highlighted({ text }: { text: string }) {
  return (
    <>
      {splitHighlight(text).map((part, index) =>
        part.match ? (
          // Parts have no identity besides their position in this string.
          <mark key={`${String(index)}-m`} className="rounded-sm bg-highlight px-0.5 text-fg">
            {part.text}
          </mark>
        ) : (
          <span key={`${String(index)}-t`}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** Colored dot of a tag (decorative; the name carries the meaning). */
function TagDot({ color }: { color: TagColor | undefined }) {
  return color ? (
    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${PALETTE_BG[color]}`} />
  ) : null;
}

/** Search query for one tag; names with spaces or quotes are quoted. */
export function tagQuery(tag: string): string {
  return /[\s"]/.test(tag) ? `tag:"${tag.replace(/"/g, '')}"` : `tag:${tag}`;
}

/** Archive state next to the title; links to the archive page when there is something to see. */
function ArchiveBadge({ bookmark, name }: { bookmark: Bookmark; name: string }) {
  const { t } = useTranslation();
  const state = bookmark.archive?.state;
  if (!state) return null;
  const label =
    state === 'done'
      ? t('archive.badgeDone')
      : state === 'pending'
        ? t('archive.badgePending')
        : state === 'failed'
          ? t('archive.badgeFailed')
          : t('archive.badgeSkipped');
  return (
    <Link
      to="/archive/$bookmarkId"
      params={{ bookmarkId: bookmark.id }}
      aria-label={`${label}: ${name}`}
      className={`ml-2 rounded-full border px-2 py-0.5 align-middle text-[0.6875rem] font-semibold hover:underline ${
        state === 'failed' ? 'border-danger text-danger' : 'border-border text-muted'
      }`}
    >
      {label}
    </Link>
  );
}

/** Result of the dead link checker, shown for broken and redirected links only. */
function LinkCheckBadge({
  bookmark,
  name,
  checking,
  onRecheck,
}: {
  bookmark: Bookmark;
  name: string;
  checking: boolean;
  onRecheck: (bookmark: Bookmark) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const check = bookmark.linkCheck;
  if (!check || (check.state !== 'broken' && check.state !== 'redirect')) return null;
  // Nothing to act on in the trash; an entry page moving within its site (checked before this
  // rule) is no news either.
  if (bookmark.status === 'trashed') return null;
  if (
    check.state === 'redirect' &&
    check.finalUrl !== null &&
    isEntryPageRedirect(bookmark.url, check.finalUrl)
  ) {
    return null;
  }
  const archived = bookmark.archive?.state === 'done';
  // The click is the confirmation: the new address replaces the old one (ADR 0054).
  const applyRedirect = (finalUrl: string) => {
    setApplying(true);
    setError(null);
    updateBookmark(bookmark.id, { url: finalUrl })
      .then(async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
          queryClient.invalidateQueries({ queryKey: linkCheckKeys.all }),
        ]);
        toast(t('linkCheck.redirectApplied'));
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setApplying(false);
      });
  };
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
    new Date(check.checkedAt),
  );
  const broken = check.state === 'broken';
  return (
    <div
      className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-1 text-sm ${
        broken ? 'bg-danger-bg text-danger' : 'bg-accent/10'
      }`}
    >
      <span className="font-medium">
        {broken
          ? check.httpStatus
            ? t('linkCheck.badgeBrokenStatus', { status: check.httpStatus })
            : t('linkCheck.badgeBroken')
          : t('linkCheck.badgeRedirect')}
      </span>
      {!broken && check.finalUrl ? (
        <span className="min-w-0 break-all text-muted">
          {t('linkCheck.redirectTo', { url: check.finalUrl })}
        </span>
      ) : null}
      <span className="text-xs text-muted">
        <time dateTime={check.checkedAt}>{t('linkCheck.checkedOn', { date })}</time>
      </span>
      {broken && !archived && check.waybackUrl ? (
        <a
          href={check.waybackUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-fg underline"
          aria-label={t('linkCheck.openWaybackLabel', { title: name })}
        >
          {t('linkCheck.openWayback')}
        </a>
      ) : null}
      {broken && archived ? (
        <Link
          to="/archive/$bookmarkId"
          params={{ bookmarkId: bookmark.id }}
          className="text-xs font-medium text-fg underline"
          aria-label={t('linkCheck.openArchiveLabel', { title: name })}
        >
          {t('linkCheck.openArchive')}
        </Link>
      ) : null}
      {!broken && check.finalUrl ? (
        <Button
          variant="ghost"
          className="px-2 py-0.5 text-xs text-fg"
          disabled={applying}
          aria-label={t('linkCheck.applyRedirectLabel', { title: name })}
          onClick={() => {
            if (check.finalUrl) applyRedirect(check.finalUrl);
          }}
        >
          {t('linkCheck.applyRedirect')}
        </Button>
      ) : null}
      <Button
        variant="ghost"
        className="px-2 py-0.5 text-xs text-fg"
        disabled={checking}
        aria-label={t('linkCheck.recheckLabel', { title: name })}
        onClick={() => {
          onRecheck(bookmark);
        }}
      >
        {checking ? t('linkCheck.checking') : t('linkCheck.recheck')}
      </Button>
      {error ? (
        <span className="w-full">
          <ErrorAlert error={error} />
        </span>
      ) : null}
    </div>
  );
}

/** "1.2 MB" in the UI language. */
function formatSize(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value)} ${units[unit] ?? 'B'}`;
}

/**
 * The collection being shown: its own chip is left out of every entry (it would repeat on each
 * line).
 */
const ShownCollection = createContext('');
/** While selecting for a bulk action, the per-entry "…" menus step aside. */
const Selecting = createContext(false);
/** Whether bookmarks can be dragged onto a collection here (not from the trash; ADR 0100). */
const DragOut = createContext(false);

/**
 * A grip to drag the entry onto a collection, besides its title and picture: grabbing the row
 * elsewhere selects text instead. A mouse shortcut only (hidden from screen readers and on touch
 * screens); the keyboard moves bookmarks with Select → Collection….
 */
function DragHandle({ bookmark }: { bookmark: Bookmark }) {
  const { t } = useTranslation();
  if (!useContext(DragOut)) return null;
  return (
    <span
      draggable
      aria-hidden="true"
      data-drag-handle=""
      data-url={bookmark.type === 'note' ? undefined : (bookmark.file?.url ?? bookmark.url)}
      title={t('bookmarks.dragHandle')}
      className="-ml-1 hidden w-3 shrink-0 cursor-grab self-center text-center leading-none text-muted opacity-40 select-none group-hover:opacity-100 active:cursor-grabbing pointer-fine:inline-block"
    >
      ⋮⋮
    </span>
  );
}

export type Layout = 'compact' | 'list' | 'cards' | 'moodboard';

interface BookmarkItemProps {
  bookmark: Bookmark;
  highlight: SearchHighlight | undefined;
  /** Found by semantic search only (ADR 0047). */
  /** Searches: how this result was found (ADR 0089). */
  matchKind?: MatchKind | undefined;
  /** Semantic search is on: offer "find similar". */
  canFindSimilar: boolean;
  onEdit: (bookmark: Bookmark) => void;
  onTrash: (bookmark: Bookmark) => void;
  onSetStatus: (bookmark: Bookmark, status: 'active' | 'catalog') => void;
  onDeleteForever: (bookmark: Bookmark) => void;
  /** Trash retention in days (0 = never); shows when a trashed bookmark is deleted. */
  retentionDays: number | undefined;
  onAddToCockpit: (bookmark: Bookmark) => void;
  onUpdate: ItemMenuProps['onUpdate'];
  onRecheck: (bookmark: Bookmark) => void;
  checking: boolean;
  layout: Layout;
  /** Set while selecting for a bulk action. */
  selection: { checked: boolean; onToggle: (id: string, range: boolean) => void } | null;
}

function BookmarkItem({
  bookmark,
  highlight,
  matchKind,
  canFindSimilar,
  onEdit,
  onTrash,
  onSetStatus,
  onAddToCockpit,
  onDeleteForever,
  onUpdate,
  retentionDays,
  layout,
  selection,
  onRecheck,
  checking,
}: BookmarkItemProps) {
  const tagColors = useTagColors();
  const formatDate = (value: Date) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(value);
  const trashedAt = bookmark.trashedAt ? new Date(bookmark.trashedAt) : null;
  const { t, i18n } = useTranslation();
  const shownCollection = useContext(ShownCollection);
  const date = new Date(bookmark.createdAt);
  const name = displayTitle(bookmark);
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a mouse shortcut only: the title link inside is the focusable, keyboard way to open it
    <li
      data-bookmark-id={bookmark.id}
      // A click anywhere on the entry opens it like its title (mouse only: the title link stays
      // the keyboard's way in).
      onClick={openFromEntry}
      className={`${
        layout === 'cards'
          ? 'flex flex-col overflow-hidden rounded-xl border border-border bg-surface'
          : 'group flex gap-3 rounded-xl border border-border bg-surface p-4'
      } ${bookmark.type === 'note' ? '' : 'cursor-pointer hover:border-border-field'}`}
    >
      {layout === 'cards' && bookmark.previewImageUrl ? (
        <img
          src={bookmark.previewImageUrl}
          alt=""
          loading="lazy"
          className="aspect-[1.91/1] w-full bg-bg object-cover"
        />
      ) : layout === 'cards' ? (
        // No preview image: a tinted cover with the site's first letter (docs/DESIGN.md).
        <div
          aria-hidden="true"
          className={`flex aspect-[1.91/1] w-full items-center justify-center font-display text-4xl font-bold ${tintFor(bookmark.url)}`}
        >
          {siteLetter(bookmark.url, bookmark.title)}
        </div>
      ) : null}
      <div className={layout === 'cards' ? 'flex gap-3 p-4' : 'contents'}>
        {layout === 'cards' ? null : <DragHandle bookmark={bookmark} />}
        {selection ? (
          <input
            type="checkbox"
            checked={selection.checked}
            aria-label={t('bulk.selectItem', { title: name })}
            className="mt-0.5 size-5 shrink-0"
            onChange={(event) => {
              // React fires change on click, so the native event knows about Shift (range).
              const native = event.nativeEvent;
              selection.onToggle(bookmark.id, native instanceof MouseEvent && native.shiftKey);
            }}
          />
        ) : null}
        <Favicon bookmark={bookmark} />
        <div className="min-w-0 flex-1">
          {bookmark.type === 'note' ? (
            // Notes have no address: the text is shown below.
            <span className="font-medium">
              {highlight?.title ? <Highlighted text={highlight.title} /> : name}
            </span>
          ) : (
            <a
              href={bookmark.file?.url ?? bookmark.url}
              target="_blank"
              rel="noopener noreferrer"
              data-bookmark-title=""
              className="text-[0.9375rem] font-semibold hover:underline"
              {...openTracking(bookmark.id)}
            >
              {highlight?.title ? <Highlighted text={highlight.title} /> : name}
              <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
            </a>
          )}
          {bookmark.type !== 'link' ? (
            <span className="ml-2 rounded-full bg-surface-muted px-2 py-0.5 align-middle text-[0.6875rem] font-semibold text-fg-secondary">
              {t(`add.typeBadge.${bookmark.type}`)}
              {bookmark.file ? ` · ${formatSize(bookmark.file.size, i18n.language)}` : ''}
              {bookmark.file?.color ? (
                <span
                  className="ms-1.5 inline-block size-2.5 rounded-full border border-border align-middle"
                  style={{ backgroundColor: bookmark.file.color }}
                  title={t(`colors.${colorBucket(bookmark.file.color)}`)}
                >
                  <span className="sr-only">
                    {t('bookmarks.imageColor', {
                      color: t(`colors.${colorBucket(bookmark.file.color)}`),
                    })}
                  </span>
                </span>
              ) : null}
            </span>
          ) : null}
          {bookmark.status === 'catalog' ? (
            <span className="ml-2 rounded-full bg-surface-muted px-2 py-0.5 align-middle text-[0.6875rem] font-semibold text-fg-secondary">
              {t('catalog.badge')}
            </span>
          ) : null}
          {matchKind ? (
            // How the search found it (docs/DESIGN.md): own text, archived text or meaning.
            <span
              className={`ml-2 rounded-full px-2 py-0.5 align-middle text-[0.6875rem] font-semibold ${MATCH_TINT[matchKind]}`}
            >
              {t(`search.kinds.${matchKind}`)}
            </span>
          ) : null}
          <ArchiveBadge bookmark={bookmark} name={name} />
          <PageChangedBadge bookmark={bookmark} name={name} />
          {bookmark.remindAt && bookmark.status !== 'trashed' ? (
            <span
              className={`ml-2 rounded-full border px-2 py-0.5 align-middle text-[0.6875rem] font-semibold ${
                isDue(bookmark.remindAt) ? 'border-accent text-fg' : 'border-border text-muted'
              }`}
            >
              {isDue(bookmark.remindAt)
                ? t('rediscover.badgeDue')
                : t('rediscover.badge', { date: formatDate(new Date(bookmark.remindAt)) })}
            </span>
          ) : null}
          <p className="truncate text-sm text-muted">
            {bookmark.type === 'link' ? `${hostname(bookmark.url)} · ` : ''}
            <time dateTime={bookmark.createdAt}>
              {t('bookmarks.savedOn', { date: formatDate(date) })}
            </time>
            {bookmark.openCount > 0 && bookmark.lastOpenedAt ? (
              <>
                {' · '}
                <time dateTime={bookmark.lastOpenedAt}>
                  {t('bookmarks.openedStats', {
                    count: bookmark.openCount,
                    date: formatDate(new Date(bookmark.lastOpenedAt)),
                  })}
                </time>
              </>
            ) : null}
          </p>
          {trashedAt ? (
            <p className="text-sm text-muted">
              <time dateTime={trashedAt.toISOString()}>
                {t('trash.trashedOn', { date: formatDate(trashedAt) })}
              </time>
              {retentionDays ? (
                <>
                  {' · '}
                  {t('trash.deletesOn', {
                    date: formatDate(new Date(trashedAt.getTime() + retentionDays * 86_400_000)),
                  })}
                </>
              ) : null}
            </p>
          ) : null}
          {bookmark.description ? (
            <p className="mt-1 line-clamp-2 text-sm">
              {highlight?.description ? (
                <Highlighted text={highlight.description} />
              ) : (
                bookmark.description
              )}
            </p>
          ) : null}
          {highlight?.content ? (
            <p className="mt-1 line-clamp-3 text-sm text-muted">
              <span className="font-medium">{t('search.fromArchive')}</span>{' '}
              <Highlighted text={highlight.content} />
            </p>
          ) : null}
          {bookmark.collectionPaths.length > 0 ||
          bookmark.tags.length > 0 ||
          bookmark.cockpitPlacements.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {bookmark.cockpitPlacements.length > 0 ? (
                <ul aria-label={t('catalog.placementsLabel')} className="flex flex-wrap gap-1">
                  {bookmark.cockpitPlacements.map((placement) => (
                    <li
                      key={placement.groupId}
                      className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs text-accent-ink"
                    >
                      {t('catalog.inCockpit')}:{' '}
                      {/* Tab and group often share a name: say it once. */}
                      {placement.tabName === placement.groupName
                        ? placement.tabName
                        : `${placement.tabName} / ${placement.groupName}`}
                    </li>
                  ))}
                </ul>
              ) : null}
              {bookmark.collections.some((collection) => collection.id !== shownCollection) ? (
                <ul aria-label={t('bookmarks.collectionsLabel')} className="flex flex-wrap gap-1">
                  {bookmark.collections
                    .filter((collection) => collection.id !== shownCollection)
                    .map((collection) => (
                      <li key={collection.id} className="max-w-full">
                        <Link
                          to="/library"
                          search={{ collection: collection.id }}
                          className="block rounded-full border border-border px-2.5 py-0.5 text-xs wrap-anywhere text-fg-secondary hover:underline"
                        >
                          {collection.path}
                        </Link>
                      </li>
                    ))}
                </ul>
              ) : null}
              {bookmark.tags.length > 0 ? (
                <ul aria-label={t('bookmarks.tagsLabel')} className="flex flex-wrap gap-1">
                  {bookmark.tags.map((tag) => (
                    <li key={tag} className="max-w-full">
                      <Link
                        to="/library"
                        search={{ q: tagQuery(tag) }}
                        aria-label={t('bookmarks.searchTag', { tag })}
                        className="flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-0.5 text-xs wrap-anywhere text-fg-secondary hover:text-fg hover:underline"
                      >
                        <TagDot color={tagColors.get(tagKey(tag))} />#{tag}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {bookmark.status !== 'trashed' ? <SuggestedTags bookmark={bookmark} /> : null}
          {bookmark.status !== 'trashed' ? <SummaryBlock bookmark={bookmark} name={name} /> : null}
          {bookmark.note.trim() !== '' ? (
            <details className="mt-2 text-sm" open={bookmark.type === 'note'}>
              <summary className="cursor-pointer text-muted">{t('bookmarks.showNote')}</summary>
              <Markdown text={bookmark.note} className="mt-2 rounded-md border border-border p-3" />
            </details>
          ) : null}
          <LinkCheckBadge
            bookmark={bookmark}
            name={name}
            checking={checking}
            onRecheck={onRecheck}
          />
          {/* In the trash nothing is loaded (it is when the bookmark is restored). */}
          {bookmark.metadataState === 'pending' && bookmark.status !== 'trashed' ? (
            <p className="mt-1 text-sm text-muted">{t('bookmarks.metadataPending')}</p>
          ) : null}
          {bookmark.status === 'trashed' ? (
            <TrashActions
              title={name}
              onRestore={() => {
                onSetStatus(bookmark, 'active');
              }}
              onDeleteForever={() => {
                onDeleteForever(bookmark);
              }}
            />
          ) : layout === 'cards' ? (
            // Cards stay calm: Edit, everything else in the "…" menu (as in the compact lines).
            <div className="mt-2 flex items-center gap-1">
              <Button
                variant="ghost"
                className="px-2 py-1 text-xs"
                aria-label={t('bookmarks.editActionLabel', { title: name })}
                onClick={() => {
                  onEdit(bookmark);
                }}
              >
                {t('bookmarks.editAction')}
              </Button>
              <ItemMenu
                bookmark={bookmark}
                name={name}
                canPlace={bookmark.cockpitPlacements.length === 0 && bookmark.type === 'link'}
                canFindSimilar={canFindSimilar}
                onEdit={onEdit}
                onTrash={onTrash}
                onSetStatus={onSetStatus}
                onAddToCockpit={onAddToCockpit}
                onUpdate={onUpdate}
              />
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 [&>button]:whitespace-nowrap">
              <Button
                variant="ghost"
                className="px-2 py-1 text-xs"
                aria-label={t('bookmarks.editActionLabel', { title: name })}
                onClick={() => {
                  onEdit(bookmark);
                }}
              >
                {t('bookmarks.editAction')}
              </Button>
              {bookmark.status === 'active' ? (
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  aria-label={t('catalog.toCatalogLabel', { title: name })}
                  onClick={() => {
                    onSetStatus(bookmark, 'catalog');
                  }}
                >
                  {t('catalog.toCatalog')}
                </Button>
              ) : bookmark.cockpitPlacements.length > 0 ? (
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  aria-label={t('catalog.backToCockpitLabel', { title: name })}
                  onClick={() => {
                    onSetStatus(bookmark, 'active');
                  }}
                >
                  {t('catalog.backToCockpit')}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  aria-label={t('catalog.activateLabel', { title: name })}
                  onClick={() => {
                    onSetStatus(bookmark, 'active');
                  }}
                >
                  {t('catalog.activate')}
                </Button>
              )}
              {bookmark.cockpitPlacements.length === 0 && bookmark.type === 'link' ? (
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  aria-label={t('catalog.addToCockpitLabel', { title: name })}
                  onClick={() => {
                    onAddToCockpit(bookmark);
                  }}
                >
                  {t('catalog.addToCockpit')}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                className="px-2 py-1 text-xs"
                aria-label={t('bookmarks.trashActionLabel', { title: name })}
                onClick={() => {
                  onTrash(bookmark);
                }}
              >
                {t('bookmarks.trashAction')}
              </Button>
              {bookmark.archive?.state === 'done' ? (
                <Link
                  to="/read/$bookmarkId"
                  params={{ bookmarkId: bookmark.id }}
                  aria-label={t('reader.readLabel', { title: name })}
                  className="inline-flex min-h-11 items-center rounded-md px-2.5 text-xs font-medium whitespace-nowrap text-fg-secondary hover:bg-surface-muted"
                >
                  {bookmark.readProgress && bookmark.readState === 'reading'
                    ? t('reader.readProgress', { percent: Math.round(bookmark.readProgress * 100) })
                    : t('reader.read')}
                </Link>
              ) : null}
              <Link
                to="/archive/$bookmarkId"
                params={{ bookmarkId: bookmark.id }}
                aria-label={t('archive.openArchiveLabel', { title: name })}
                className="inline-flex min-h-11 items-center rounded-md px-2.5 text-xs font-medium whitespace-nowrap text-fg-secondary hover:bg-surface-muted"
              >
                {t('archive.openArchive')}
              </Link>
              {canFindSimilar ? (
                <Link
                  to="/library"
                  search={{ similar: bookmark.id }}
                  aria-label={t('ai.findSimilarLabel', { title: name })}
                  className="inline-flex min-h-11 items-center rounded-md px-2.5 text-xs font-medium whitespace-nowrap text-fg-secondary hover:bg-surface-muted"
                >
                  {t('ai.findSimilar')}
                </Link>
              ) : null}
              {/* Everything else (read state, pin, …) in the "…" menu, as in the other layouts. */}
              <ItemMenu
                bookmark={bookmark}
                name={name}
                canPlace={bookmark.cockpitPlacements.length === 0 && bookmark.type === 'link'}
                canFindSimilar={canFindSimilar}
                onEdit={onEdit}
                onTrash={onTrash}
                onSetStatus={onSetStatus}
                onAddToCockpit={onAddToCockpit}
                onUpdate={onUpdate}
              />
            </div>
          )}
        </div>
        {layout === 'list' && bookmark.previewImageUrl ? (
          <img
            src={bookmark.previewImageUrl}
            alt=""
            loading="lazy"
            className="hidden h-16 w-28 shrink-0 rounded object-cover sm:block"
          />
        ) : null}
      </div>
    </li>
  );
}

interface CompactItemProps {
  bookmark: Bookmark;
  highlight: SearchHighlight | undefined;
  matchKind?: MatchKind | undefined;
  canFindSimilar: boolean;
  onEdit: (bookmark: Bookmark) => void;
  onTrash: (bookmark: Bookmark) => void;
  onSetStatus: (bookmark: Bookmark, status: 'active' | 'catalog') => void;
  onAddToCockpit: (bookmark: Bookmark) => void;
  onUpdate: (
    bookmark: Bookmark,
    changes: { readState?: 'read' | 'unread'; pinned?: boolean },
  ) => void;
  selection: BookmarkItemProps['selection'];
}

const ICON_BUTTON =
  'grid size-9 shrink-0 place-items-center rounded-lg text-fg-secondary hover:bg-surface-muted hover:text-fg';

/**
 * One line per bookmark (docs/DESIGN.md, ADR 0091): title and description, then site, date,
 * collections and tags. The frequent actions appear as icons on hover or focus; everything
 * else is in the "…" menu, which is the only control on touch screens.
 */
interface ItemMenuProps {
  bookmark: Bookmark;
  name: string;
  canPlace: boolean;
  canFindSimilar: boolean;
  onEdit: (bookmark: Bookmark) => void;
  onTrash: (bookmark: Bookmark) => void;
  onSetStatus: (bookmark: Bookmark, status: 'active' | 'catalog') => void;
  onAddToCockpit: (bookmark: Bookmark) => void;
  onUpdate: (
    bookmark: Bookmark,
    changes: { readState?: 'read' | 'unread'; pinned?: boolean },
  ) => void;
}

/** The "…" menu of an entry (compact lines and cards): every action in one place. */
function ItemMenu({
  bookmark,
  name,
  canPlace,
  canFindSimilar,
  onEdit,
  onTrash,
  onSetStatus,
  onAddToCockpit,
  onUpdate,
}: ItemMenuProps) {
  const { t } = useTranslation();
  const selecting = useContext(Selecting);
  if (selecting) return null;
  return (
    <Menu
      label={t('bookmarks.moreActions', { title: name })}
      button={<MoreIcon />}
      buttonClassName={`${ICON_BUTTON} aria-expanded:bg-surface-muted`}
    >
      {(close) => {
        const run = (action: () => void) => () => {
          close();
          action();
        };
        return (
          <>
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={run(() => {
                onEdit(bookmark);
              })}
            >
              {t('bookmarks.editAction')}
            </button>
            {canPlace ? (
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM}
                onClick={run(() => {
                  onAddToCockpit(bookmark);
                })}
              >
                {t('catalog.addToCockpit')} …
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={run(() => {
                onSetStatus(bookmark, bookmark.status === 'active' ? 'catalog' : 'active');
              })}
            >
              {bookmark.status === 'active'
                ? t('catalog.toCatalog')
                : bookmark.cockpitPlacements.length > 0
                  ? t('catalog.backToCockpit')
                  : t('catalog.activate')}
            </button>
            {bookmark.archive?.state === 'done' ? (
              <Link
                to="/read/$bookmarkId"
                params={{ bookmarkId: bookmark.id }}
                role="menuitem"
                className={MENU_ITEM}
              >
                {t('reader.read')}
              </Link>
            ) : null}
            <Link
              to="/archive/$bookmarkId"
              params={{ bookmarkId: bookmark.id }}
              role="menuitem"
              className={MENU_ITEM}
            >
              {t('archive.openArchive')}
            </Link>
            {canFindSimilar ? (
              <Link
                to="/library"
                search={{ similar: bookmark.id }}
                role="menuitem"
                className={MENU_ITEM}
              >
                {t('ai.findSimilar')}
              </Link>
            ) : null}
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={run(() => {
                onUpdate(bookmark, {
                  readState: bookmark.readState === 'read' ? 'unread' : 'read',
                });
              })}
            >
              {bookmark.readState === 'read' ? t('bookmarks.markUnread') : t('bookmarks.markRead')}
            </button>
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={run(() => {
                onUpdate(bookmark, { pinned: !bookmark.pinned });
              })}
            >
              {bookmark.pinned ? t('bookmarks.unpin') : t('bookmarks.pin')}
            </button>
            <div role="separator" className="my-1 h-px bg-border" />
            <button
              type="button"
              role="menuitem"
              className={`${MENU_ITEM} text-danger`}
              onClick={run(() => {
                onTrash(bookmark);
              })}
            >
              {t('bookmarks.trashAction')}
            </button>
          </>
        );
      }}
    </Menu>
  );
}

/**
 * A moodboard tile: the preview image as large as it comes (columns of varying height, good for
 * pictures and visual sites), the name below, every action in the "…" menu.
 */
function MoodboardItem({
  bookmark,
  canFindSimilar,
  onEdit,
  onTrash,
  onSetStatus,
  onAddToCockpit,
  onUpdate,
}: Omit<ItemMenuProps, 'name' | 'canPlace'>) {
  const { t } = useTranslation();
  const name = displayTitle(bookmark);
  const image =
    bookmark.previewImageUrl ?? (bookmark.type === 'image' ? (bookmark.file?.url ?? null) : null);
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a mouse shortcut only: the title link inside is the focusable, keyboard way to open it
    <li
      data-bookmark-id={bookmark.id}
      onClick={openFromEntry}
      className="group cursor-pointer break-inside-avoid overflow-hidden rounded-xl border border-border bg-surface hover:shadow-md"
    >
      {image ? (
        <img src={image} alt="" loading="lazy" className="block w-full bg-surface-muted" />
      ) : (
        // No picture: a low tile with a large site icon or initial – a big empty area with a tiny
        // icon looked like an image still loading.
        <div
          aria-hidden="true"
          className={`flex h-24 items-center justify-center font-display text-4xl font-bold ${tintFor(bookmark.url)}`}
        >
          {bookmark.faviconUrl ? (
            <img
              src={bookmark.faviconUrl}
              alt=""
              loading="lazy"
              className="size-10 rounded-lg bg-white/85 p-1"
            />
          ) : (
            siteLetter(bookmark.url, bookmark.title)
          )}
        </div>
      )}
      <div className="flex items-start gap-1 p-3">
        <div className="min-w-0 flex-1">
          <a
            href={bookmark.file?.url ?? bookmark.url}
            target="_blank"
            rel="noopener noreferrer"
            data-bookmark-title=""
            className="line-clamp-2 text-sm font-semibold group-hover:underline"
            {...openTracking(bookmark.id)}
          >
            {name}
            <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
          </a>
          <span className="block truncate text-xs text-muted">{hostname(bookmark.url)}</span>
        </div>
        <ItemMenu
          bookmark={bookmark}
          name={name}
          canPlace={bookmark.cockpitPlacements.length === 0 && bookmark.type === 'link'}
          canFindSimilar={canFindSimilar}
          onEdit={onEdit}
          onTrash={onTrash}
          onSetStatus={onSetStatus}
          onAddToCockpit={onAddToCockpit}
          onUpdate={onUpdate}
        />
      </div>
    </li>
  );
}

function CompactItem({
  bookmark,
  highlight,
  matchKind,
  canFindSimilar,
  onEdit,
  onTrash,
  onSetStatus,
  onAddToCockpit,
  onUpdate,
  selection,
}: CompactItemProps) {
  const { t, i18n } = useTranslation();
  const shownCollection = useContext(ShownCollection);
  const tagColors = useTagColors();
  const name = displayTitle(bookmark);
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
    new Date(bookmark.createdAt),
  );
  const canPlace = bookmark.cockpitPlacements.length === 0 && bookmark.type === 'link';
  const broken = bookmark.linkCheck?.state === 'broken';
  const chip = 'shrink-0 rounded-full px-2 py-px text-[0.6875rem] font-semibold whitespace-nowrap';
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a mouse shortcut only: the title link inside is the focusable, keyboard way to open it
    <li
      data-bookmark-id={bookmark.id}
      onClick={openFromEntry}
      className={`group flex min-h-14 items-center gap-3 border-b border-border px-3 py-2 last:border-b-0 hover:bg-bg/60 sm:px-4 ${
        bookmark.type === 'note' ? '' : 'cursor-pointer'
      }`}
    >
      <DragHandle bookmark={bookmark} />
      {selection ? (
        <input
          type="checkbox"
          checked={selection.checked}
          aria-label={t('bulk.selectItem', { title: name })}
          className="size-5 shrink-0"
          onChange={(event) => {
            const native = event.nativeEvent;
            selection.onToggle(bookmark.id, native instanceof MouseEvent && native.shiftKey);
          }}
        />
      ) : null}
      <Favicon bookmark={bookmark} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          {bookmark.type === 'note' ? (
            <span className="truncate font-semibold">
              {highlight?.title ? <Highlighted text={highlight.title} /> : name}
            </span>
          ) : (
            <a
              href={bookmark.file?.url ?? bookmark.url}
              target="_blank"
              rel="noopener noreferrer"
              data-bookmark-title=""
              // relative: the screen-reader hint inside is absolutely placed and must stay
              // inside the truncated link, not widen the page.
              className="relative min-w-0 truncate text-[0.9375rem] font-semibold group-hover:underline sm:max-w-[60%] sm:shrink-0"
              {...openTracking(bookmark.id)}
            >
              {highlight?.title ? <Highlighted text={highlight.title} /> : name}
              <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
            </a>
          )}
          {matchKind ? (
            <span className={`${chip} ${MATCH_TINT[matchKind]}`}>
              {t(`search.kinds.${matchKind}`)}
            </span>
          ) : null}
          {bookmark.type !== 'link' ? (
            <span className={`${chip} bg-surface-muted text-fg-secondary`}>
              {t(`add.typeBadge.${bookmark.type}`)}
            </span>
          ) : null}
          {bookmark.status === 'catalog' ? (
            <span className={`${chip} bg-surface-muted text-fg-secondary`}>
              {t('catalog.badge')}
            </span>
          ) : null}
          {broken ? (
            <span className={`${chip} bg-danger-bg text-danger`}>{t('linkCheck.badgeBroken')}</span>
          ) : null}
          {bookmark.description ? (
            <span className="hidden min-w-0 truncate text-sm text-muted md:inline">
              {highlight?.description ? (
                <Highlighted text={highlight.description} />
              ) : (
                bookmark.description
              )}
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 overflow-hidden text-[0.8125rem] whitespace-nowrap text-muted">
          {/* The address keeps a readable part on narrow screens; the chips after it get cut
              instead (review 3, N-K10: on phones only "(" was left of it). */}
          <span className="min-w-[min(8rem,40%)] truncate">
            {bookmark.type === 'link' ? `${hostname(bookmark.url)} · ` : ''}
            <time dateTime={bookmark.createdAt}>{date}</time>
          </span>
          {bookmark.collections.some((collection) => collection.id !== shownCollection) ? (
            <ul aria-label={t('bookmarks.collectionsLabel')} className="flex gap-1">
              {bookmark.collections
                .filter((collection) => collection.id !== shownCollection)
                .map((collection) => (
                  <li key={collection.id}>
                    <Link
                      to="/library"
                      search={{ collection: collection.id }}
                      className="flex min-h-6 items-center rounded-full border border-border px-2 text-xs text-fg-secondary hover:underline"
                    >
                      {collection.path}
                    </Link>
                  </li>
                ))}
            </ul>
          ) : null}
          {bookmark.tags.length > 0 ? (
            <ul aria-label={t('bookmarks.tagsLabel')} className="flex gap-1">
              {bookmark.tags.map((tag) => (
                <li key={tag}>
                  <Link
                    to="/library"
                    search={{ q: tagQuery(tag) }}
                    aria-label={t('bookmarks.searchTag', { tag })}
                    className="flex min-h-6 items-center gap-1 rounded-full bg-surface-muted px-2 text-xs text-fg-secondary hover:text-fg hover:underline"
                  >
                    <TagDot color={tagColors.get(tagKey(tag))} />#{tag}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {highlight?.content ? (
          <p className="mt-0.5 truncate text-[0.8125rem] text-muted">
            <span className="font-medium">{t('search.fromArchive')}</span>{' '}
            <Highlighted text={highlight.content} />
          </p>
        ) : null}
      </div>
      {/* Hover and keyboard focus show the frequent actions; touch screens use the menu. */}
      {/* While selecting, the quick icons would only distract from the checkboxes. */}
      <div
        className={`hidden shrink-0 items-center gap-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:hidden ${
          selection ? '' : 'md:flex'
        }`}
      >
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label={t('bookmarks.editActionLabel', { title: name })}
          title={t('bookmarks.editAction')}
          onClick={() => {
            onEdit(bookmark);
          }}
        >
          <EditIcon />
        </button>
        {canPlace ? (
          <button
            type="button"
            className={ICON_BUTTON}
            aria-label={t('catalog.addToCockpitLabel', { title: name })}
            title={t('catalog.addToCockpit')}
            onClick={() => {
              onAddToCockpit(bookmark);
            }}
          >
            <CockpitIcon className="size-4" />
          </button>
        ) : null}
        <Link
          to="/archive/$bookmarkId"
          params={{ bookmarkId: bookmark.id }}
          className={ICON_BUTTON}
          aria-label={t('archive.openArchiveLabel', { title: name })}
          title={t('archive.openArchive')}
        >
          <ArchiveIcon />
        </Link>
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label={t('bookmarks.trashActionLabel', { title: name })}
          title={t('bookmarks.trashAction')}
          onClick={() => {
            onTrash(bookmark);
          }}
        >
          <TrashIcon />
        </button>
      </div>
      <ItemMenu
        bookmark={bookmark}
        name={name}
        canPlace={canPlace}
        canFindSimilar={canFindSimilar}
        onEdit={onEdit}
        onTrash={onTrash}
        onSetStatus={onSetStatus}
        onAddToCockpit={onAddToCockpit}
        onUpdate={onUpdate}
      />
    </li>
  );
}

interface BookmarkListProps {
  emptyText: string;
  /** Search query; empty shows the bookmarks of `view`. */
  q?: string;
  view?: LibraryView;
  /** Only bookmarks in this collection (and its sub-collections). */
  collectionId?: string;
  /** Trash retention (days, 0 = never), to show when trashed bookmarks are deleted. */
  retentionDays?: number;
  layout?: Layout;
  /** Bookmarks similar in meaning to this one (ADR 0047). */
  similarTo?: string;
  /** Where the search looks for the words (ADR 0089). */
  mode?: SearchMode;
  /** Order of a plain listing (ADR 0106); searches keep their relevance order. */
  sort?: BookmarkSort;
  /**
   * Selecting for bulk actions, controlled by the page (which shows the "Select" button in its
   * toolbar); without it the list shows its own button.
   */
  selection?: { selecting: boolean; onChange: (selecting: boolean) => void };
}

/** Hit kinds in the design's colors: petrol for own text, amber for full text, violet for meaning. */
const MATCH_TINT: Record<MatchKind, string> = {
  text: 'bg-accent-soft text-accent-ink',
  content: 'bg-amber-soft text-amber-ink',
  meaning: 'bg-ai-soft text-ai-ink',
};

export function BookmarkList({
  emptyText,
  q = '',
  view = 'library',
  collectionId = '',
  retentionDays,
  layout: chosenLayout = 'compact',
  similarTo = '',
  mode = 'all',
  sort = 'newest',
  selection: controlled,
}: BookmarkListProps) {
  const { t } = useTranslation();
  // The trash shows dates and restore buttons that need the full entry.
  // The trash needs its restore and delete buttons in view: always the list there.
  const layout: Layout =
    view === 'trash' && (chosenLayout === 'compact' || chosenLayout === 'moodboard')
      ? 'list'
      : chosenLayout;
  const query = useInfiniteQuery(bookmarkListQuery(q, view, collectionId, similarTo, mode, sort));
  const canFindSimilar = useQuery(aiStatusQuery).data?.features.semanticSearch ?? false;
  const queryClient = useQueryClient();
  // Older images get their main color measured once they are listed (ADR 0072).
  const pages = query.data?.pages;
  useEffect(() => {
    if (!pages) return;
    void fillImageColors(pages.flatMap((page) => page.items))
      .then((stored) => {
        if (stored) return queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
        return undefined;
      })
      .catch((caught: unknown) => {
        // Only a convenience: the image works without its color.
        console.warn('Could not measure image colors', caught);
      });
  }, [pages, queryClient]);
  const toast = useToast();
  const [editing, setEditing] = useState<Bookmark | null>(null);
  const [placing, setPlacing] = useState<Bookmark | null>(null);
  const closePlace = useCallback(() => {
    setPlacing(null);
  }, []);
  const [actionError, setActionError] = useState<unknown>(null);
  const closeEdit = useCallback(() => {
    setEditing(null);
  }, []);
  const [checking, setChecking] = useState<string | null>(null);
  const [ownSelecting, setOwnSelecting] = useState(false);
  const selecting = controlled ? controlled.selecting : ownSelecting;
  const setSelecting = controlled ? controlled.onChange : setOwnSelecting;
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  /** Last toggled bookmark: Shift+click selects the range from here. */
  const anchor = useRef<string | null>(null);

  const removeFromList = (id: string) => {
    queryClient.setQueryData<ListData>(
      bookmarkKeys.list(q.trim(), view, collectionId, similarTo, mode, sort),
      (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.filter((b) => b.id !== id),
              })),
            }
          : data,
    );
  };

  const onTrash = (bookmark: Bookmark) => {
    setActionError(null);
    const items = query.data?.pages.flatMap((page) => page.items) ?? [];
    focusNeighbour(items, bookmark.id);
    removeFromList(bookmark.id);
    const previousStatus = bookmark.status === 'catalog' ? 'catalog' : 'active';
    trashBookmark(bookmark.id).then(
      () => {
        // The sidebar's counts per collection change too.
        void queryClient.invalidateQueries({ queryKey: collectionKeys.all });
        toast(t('bookmarks.movedToTrash'), {
          action: {
            label: t('bookmarks.undo'),
            onClick: () => {
              void restoreBookmark(bookmark.id, previousStatus).then(
                async () => {
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
                    queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
                  ]);
                  toast(t('bookmarks.restored'));
                },
                (error: unknown) => {
                  setActionError(error);
                },
              );
            },
          },
        });
      },
      async (error: unknown) => {
        setActionError(
          error instanceof ApiRequestError ? error : new ApiRequestError('INTERNAL', 0),
        );
        await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
      },
    );
  };

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      // The sidebar counts per collection change with the trash too.
      queryClient.invalidateQueries({ queryKey: collectionKeys.all }),
    ]);

  const onSetStatus = (bookmark: Bookmark, status: 'active' | 'catalog') => {
    setActionError(null);
    const fromTrash = bookmark.status === 'trashed';
    const previous = bookmark.status === 'catalog' ? 'catalog' : 'active';
    // In a plain listing the bookmark leaves the current view; search results keep it (with a new badge).
    if (q.trim() === '') {
      focusNeighbour(query.data?.pages.flatMap((page) => page.items) ?? [], bookmark.id);
      removeFromList(bookmark.id);
    }
    const message = fromTrash
      ? t('trash.restored')
      : status === 'catalog'
        ? t('catalog.movedToCatalog')
        : bookmark.cockpitPlacements.length > 0
          ? t('catalog.backInCockpit')
          : t('catalog.activated');
    updateBookmark(bookmark.id, { status }).then(
      async () => {
        await invalidateAll();
        toast(message, {
          action: {
            label: t('bookmarks.undo'),
            onClick: () => {
              // Undoing a restore moves the bookmark back to the trash.
              void (
                fromTrash
                  ? trashBookmark(bookmark.id)
                  : updateBookmark(bookmark.id, { status: previous })
              ).then(invalidateAll, (error: unknown) => {
                setActionError(error);
              });
            },
          },
        });
      },
      async (error: unknown) => {
        setActionError(error);
        await invalidateAll();
      },
    );
  };

  const onRecheck = (bookmark: Bookmark) => {
    setActionError(null);
    setChecking(bookmark.id);
    checkLink(bookmark.id).then(
      async (checked) => {
        const state = checked.linkCheck?.state;
        toast(
          state === 'ok'
            ? t('linkCheck.recheckedOk')
            : state === 'redirect'
              ? t('linkCheck.recheckedRedirect')
              : state === 'broken'
                ? t('linkCheck.recheckedBroken')
                : t('linkCheck.recheckedOther'),
        );
        setChecking(null);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: bookmarkKeys.all }),
          queryClient.invalidateQueries({ queryKey: linkCheckKeys.all }),
        ]);
      },
      (error: unknown) => {
        setChecking(null);
        setActionError(error);
      },
    );
  };

  const onUpdate = (
    bookmark: Bookmark,
    changes: { readState?: 'read' | 'unread'; pinned?: boolean },
  ) => {
    setActionError(null);
    const message =
      changes.pinned === undefined
        ? changes.readState === 'read'
          ? t('bookmarks.markedRead')
          : t('bookmarks.markedUnread')
        : changes.pinned
          ? t('bookmarks.pinned')
          : t('bookmarks.unpinned');
    updateBookmark(bookmark.id, changes).then(
      async () => {
        await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
        toast(message);
      },
      (error: unknown) => {
        setActionError(error);
      },
    );
  };

  const onDeleteForever = (bookmark: Bookmark) => {
    setActionError(null);
    focusNeighbour(query.data?.pages.flatMap((page) => page.items) ?? [], bookmark.id);
    removeFromList(bookmark.id);
    deleteForever(bookmark.id).then(
      () => {
        toast(t('trash.deleted'));
      },
      async (error: unknown) => {
        setActionError(error);
        await invalidateAll();
      },
    );
  };

  if (query.isPending) return <p className="text-muted">{t('common.loading')}</p>;
  if (query.isError) return <ErrorAlert error={query.error} />;

  const items = query.data.pages.flatMap((page) => page.items);
  const highlights = Object.assign(
    {},
    ...query.data.pages.map((page) => page.highlights),
  ) as Record<string, SearchHighlight>;
  const total = query.data.pages[0]?.total ?? null;
  const searching = q.trim() !== '' && similarTo === '';
  // How each search result was found (ADR 0089); not for "find similar", where all are.
  const matchKinds = Object.assign(
    {},
    ...(similarTo === '' ? query.data.pages.map((page) => page.matchKinds ?? {}) : []),
  ) as Record<string, MatchKind>;
  const tookMs = query.data.pages[0]?.tookMs;
  // Only listed bookmarks count (the selection survives paging, but not a new query).
  const selectedIds = items.filter((b) => selected.has(b.id)).map((b) => b.id);

  const onToggle = (id: string, range: boolean) => {
    const next = new Set(selected);
    const select = !next.has(id);
    const from = range && anchor.current ? items.findIndex((b) => b.id === anchor.current) : -1;
    const to = items.findIndex((b) => b.id === id);
    const span =
      from === -1 ? [id] : items.slice(Math.min(from, to), Math.max(from, to) + 1).map((b) => b.id);
    for (const each of span) {
      if (select) next.add(each);
      else next.delete(each);
    }
    anchor.current = id;
    setSelected(next);
  };

  return (
    <ShownCollection.Provider value={collectionId}>
      <Selecting.Provider value={selecting}>
        <DragOut.Provider value={view !== 'trash'}>
          <div className="flex flex-col gap-4">
            {selecting ? (
              <BulkBar
                view={view}
                selected={selectedIds}
                loaded={items.length}
                total={total}
                onSelectAll={() => {
                  setSelected(new Set(items.map((b) => b.id)));
                }}
                onSelectEverything={async () => {
                  // Load the remaining pages (one bulk action takes BULK_IDS_MAX at most), then
                  // select what is listed: the selection only ever holds listed bookmarks.
                  let result = await query.fetchNextPage();
                  const count = () =>
                    (result.data?.pages ?? []).reduce((sum, page) => sum + page.items.length, 0);
                  while (result.hasNextPage && count() < BULK_IDS_MAX && !result.isError) {
                    result = await query.fetchNextPage();
                  }
                  const all = (result.data?.pages ?? []).flatMap((page) => page.items);
                  setSelected(new Set(all.slice(0, BULK_IDS_MAX).map((b) => b.id)));
                }}
                onSelectNone={() => {
                  setSelected(new Set());
                }}
                onFinish={() => {
                  setSelecting(false);
                  setSelected(new Set());
                  anchor.current = null;
                }}
              />
            ) : items.length > 0 && !controlled ? (
              <div className="flex justify-end">
                <Button
                  variant="secondary"
                  className="px-3 py-1.5"
                  onClick={() => {
                    setSelecting(true);
                  }}
                >
                  {t('bulk.select')}
                </Button>
              </div>
            ) : null}
            {searching ? (
              // Announced politely, so screen reader users hear how many results their typing found.
              // The time is for the curious (hover), not part of what everyone reads.
              <p
                role="status"
                className="text-sm text-muted"
                title={tookMs === undefined ? undefined : t('search.took', { ms: tookMs })}
              >
                {t('search.count', { count: total ?? items.length })}
              </p>
            ) : null}
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted">
                {searching ? t('search.noResults', { q: q.trim() }) : emptyText}
              </p>
            ) : null}
            {items.length === 0 && searching ? <DidYouMean q={q} mode={mode} /> : null}
            <ErrorAlert error={actionError} />
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a mouse shortcut only: the keyboard moves bookmarks with Select → Collection… */}
            <ul
              // Dragging a bookmark's title or picture onto a collection in the sidebar moves it
              // there (with the whole selection when it is selected); not from the trash.
              onDragStart={
                view === 'trash'
                  ? undefined
                  : (event) => {
                      const entry =
                        event.target instanceof Element
                          ? event.target.closest<HTMLElement>('[data-bookmark-id]')
                          : null;
                      const id = entry?.dataset.bookmarkId;
                      if (id) {
                        writeBookmarkDrag(
                          event.dataTransfer,
                          draggedIds(id, selecting ? selectedIds : []),
                        );
                      }
                      // From the grip: the address too (like dragging the title, it drops into
                      // other apps and tabs), and the whole entry as the picture under the pointer.
                      const handle =
                        event.target instanceof HTMLElement && 'dragHandle' in event.target.dataset
                          ? event.target
                          : null;
                      if (handle && entry) {
                        const url = handle.dataset.url;
                        if (url) {
                          event.dataTransfer.setData('text/uri-list', url);
                          event.dataTransfer.setData('text/plain', url);
                        }
                        event.dataTransfer.setDragImage(entry, 16, 16);
                      }
                    }
              }
              aria-label={searching ? t('search.resultsLabel') : t('bookmarks.listLabel')}
              aria-busy={query.isFetching && query.isPlaceholderData}
              className={
                layout === 'cards'
                  ? 'grid gap-5 sm:grid-cols-2 xl:grid-cols-3'
                  : layout === 'moodboard'
                    ? 'columns-2 gap-4 sm:columns-3 xl:columns-4 [&>li]:mb-4'
                    : layout === 'compact'
                      ? items.length > 0
                        ? 'flex flex-col rounded-xl border border-border bg-surface'
                        : ''
                      : 'flex flex-col gap-3'
              }
            >
              {items.map((bookmark) =>
                layout === 'moodboard' ? (
                  <MoodboardItem
                    key={bookmark.id}
                    bookmark={bookmark}
                    canFindSimilar={canFindSimilar}
                    onEdit={setEditing}
                    onTrash={onTrash}
                    onSetStatus={onSetStatus}
                    onAddToCockpit={setPlacing}
                    onUpdate={onUpdate}
                  />
                ) : layout === 'compact' ? (
                  <CompactItem
                    key={bookmark.id}
                    bookmark={bookmark}
                    highlight={highlights[bookmark.id]}
                    matchKind={matchKinds[bookmark.id]}
                    canFindSimilar={canFindSimilar}
                    onEdit={setEditing}
                    onTrash={onTrash}
                    onSetStatus={onSetStatus}
                    onAddToCockpit={setPlacing}
                    onUpdate={onUpdate}
                    selection={selecting ? { checked: selected.has(bookmark.id), onToggle } : null}
                  />
                ) : (
                  <BookmarkItem
                    key={bookmark.id}
                    bookmark={bookmark}
                    highlight={highlights[bookmark.id]}
                    matchKind={matchKinds[bookmark.id]}
                    canFindSimilar={canFindSimilar}
                    onEdit={setEditing}
                    onTrash={onTrash}
                    onSetStatus={onSetStatus}
                    onAddToCockpit={setPlacing}
                    onDeleteForever={onDeleteForever}
                    onUpdate={onUpdate}
                    retentionDays={retentionDays}
                    layout={layout}
                    onRecheck={onRecheck}
                    checking={checking === bookmark.id}
                    selection={selecting ? { checked: selected.has(bookmark.id), onToggle } : null}
                  />
                ),
              )}
            </ul>
            <Dialog open={editing !== null} onClose={closeEdit} title={t('bookmarks.editTitle')}>
              {editing ? (
                <BookmarkForm
                  bookmark={editing}
                  onCancel={closeEdit}
                  onSaved={() => {
                    closeEdit();
                    toast(t('bookmarks.updated'));
                  }}
                />
              ) : null}
            </Dialog>
            <Dialog
              open={placing !== null}
              onClose={closePlace}
              title={t('catalog.addToCockpitTitle')}
            >
              {placing ? (
                <AddToCockpitForm
                  place={placeBookmark(placing.id)}
                  onCancel={closePlace}
                  onAdded={() => {
                    closePlace();
                    toast(t('catalog.added'));
                  }}
                />
              ) : null}
            </Dialog>
            {query.hasNextPage ? (
              <Button
                variant="secondary"
                className="self-center"
                disabled={query.isFetchingNextPage}
                onClick={() => {
                  void query.fetchNextPage();
                }}
              >
                {query.isFetchingNextPage ? t('bookmarks.loadingMore') : t('bookmarks.loadMore')}
              </Button>
            ) : null}
          </div>
        </DragOut.Provider>
      </Selecting.Provider>
    </ShownCollection.Provider>
  );
}

/**
 * No results: a forgiving second try with the front parts of the words (typos usually sit
 * further back), offered as "Did you mean …?", and a hint to search the full text.
 */
function DidYouMean({ q, mode }: { q: string; mode: SearchMode }) {
  const { t } = useTranslation();
  const loose = looserQuery(q);
  const tried = loose !== q.trim();
  const similar = useQuery({
    queryKey: ['did-you-mean', loose, mode],
    queryFn: async ({ signal }): Promise<Bookmark[]> =>
      (
        await unwrap(
          api.GET('/bookmarks', {
            params: { query: { q: loose, limit: 5, ...(mode === 'all' ? {} : { mode }) } },
            signal,
          }),
        )
      ).items,
    enabled: tried,
  });
  const found = similar.data ?? [];
  return (
    <div className="flex flex-col gap-2 text-sm">
      {found.length > 0 ? (
        <section aria-label={t('search.didYouMean')} className="flex flex-col gap-1">
          <h2 className="font-medium">{t('search.didYouMean')}</h2>
          <ul className="flex flex-col gap-0.5">
            {found.map((bookmark) => (
              <li key={bookmark.id}>
                <a
                  href={bookmark.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-md px-2 hover:bg-surface-muted"
                  {...openTracking(bookmark.id)}
                >
                  <FaviconTile
                    url={bookmark.url}
                    faviconUrl={bookmark.faviconUrl}
                    title={bookmark.title}
                    size="sm"
                  />
                  {displayTitle(bookmark)}
                  <span className="sr-only"> {t('bookmarks.opensInNewTab')}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {mode === 'all' || mode === 'text' ? (
        <p className="text-muted">
          {t('search.tryHint')}{' '}
          <Link to="/library" search={{ q, mode: 'content' }} className="underline">
            {t('search.tryContent')}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
