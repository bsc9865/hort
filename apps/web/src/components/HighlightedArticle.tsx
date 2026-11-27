import { HIGHLIGHT_COLORS, type Highlight, type HighlightColor } from '@hort/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createHighlight,
  deleteHighlight,
  highlightKeys,
  highlightsQuery,
  updateHighlight,
} from '../api/highlights.js';
import { anchor, selectorFor } from '../lib/highlight-anchor.js';
import { plainText, rangeOffsets, wrapRange } from '../lib/highlight-dom.js';
import { useHotkey } from '../lib/hotkeys.js';
import { Markdown } from '../lib/markdown.js';
import { ErrorAlert } from './ErrorAlert.js';

interface Pending {
  start: number;
  end: number;
  top: number;
  left: number;
}

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

/**
 * The reader view's article with highlights (ADR 0035): marks in the text, a toolbar to
 * highlight the selected text, and a side panel listing all highlights (keyboard friendly).
 */
export function HighlightedArticle({
  bookmarkId,
  html,
  panelOpen,
  onPanelChange,
  onAnnounce,
}: {
  bookmarkId: string;
  html: string;
  panelOpen: boolean;
  onPanelChange: (open: boolean) => void;
  onAnnounce: (message: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const container = useRef<HTMLDivElement>(null);
  const highlights = useQuery(highlightsQuery(bookmarkId));
  const items = useMemo(() => highlights.data ?? [], [highlights.data]);
  const [pending, setPending] = useState<Pending | null>(null);

  // The article's plain text, parsed exactly like the container's innerHTML (a <template> is
  // inert and keeps leading whitespace that a full-document parse would drop).
  const text = useMemo(() => {
    const template = document.createElement('template');
    template.innerHTML = html;
    return plainText(template.content);
  }, [html]);
  const anchored = useMemo(
    () => items.map((item) => ({ item, range: anchor(text, item) })),
    [items, text],
  );

  // Render the article and wrap the highlights (the HTML is sanitized on the server, ADR 0033).
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    element.innerHTML = html;
    for (const { item, range } of anchored) {
      if (range) {
        wrapRange(element, range.start, range.end, {
          id: item.id,
          color: item.color,
          label: t('highlights.markLabel', { text: short(item.text) }),
        });
      }
    }
  }, [html, anchored, t]);

  // Track the selection inside the article to offer the highlight toolbar.
  useEffect(() => {
    const update = () => {
      const element = container.current;
      const selection = document.getSelection();
      if (!element || !selection || selection.isCollapsed || selection.rangeCount === 0) {
        setPending(null);
        return;
      }
      const range = selection.getRangeAt(0);
      const offsets = rangeOffsets(element, range);
      if (!offsets || text.slice(offsets.start, offsets.end).trim() === '') {
        setPending(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      setPending({
        ...offsets,
        top: Math.max(8, rect.top - 48),
        left: Math.min(window.innerWidth - 120, Math.max(120, rect.left + rect.width / 2)),
      });
    };
    document.addEventListener('selectionchange', update);
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      document.removeEventListener('selectionchange', update);
      window.removeEventListener('scroll', update);
    };
  }, [text]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: highlightKeys.all });
  const create = useMutation({
    mutationFn: ({ start, end, color }: { start: number; end: number; color: HighlightColor }) =>
      createHighlight(bookmarkId, { ...selectorFor(text, start, end), color, note: '' }),
    onSuccess: async () => {
      document.getSelection()?.removeAllRanges();
      setPending(null);
      await refresh();
      onAnnounce(t('highlights.created'));
    },
  });
  const highlightSelection = (color: HighlightColor) => {
    if (pending) create.mutate({ start: pending.start, end: pending.end, color });
  };
  useHotkey('h', () => {
    highlightSelection('yellow');
  });

  const focusItem = (id: string) => {
    onPanelChange(true);
    requestAnimationFrame(() => {
      document.getElementById(`hl-item-${id}`)?.focus();
    });
  };
  // A click on a mark opens its entry in the panel (native listener on the generated marks).
  useEffect(() => {
    const element = container.current;
    if (!element) return undefined;
    const onClick = (event: MouseEvent) => {
      const mark =
        event.target instanceof Element ? event.target.closest('mark[data-highlight]') : null;
      const id = mark instanceof HTMLElement ? mark.dataset.highlight : undefined;
      if (id && document.getSelection()?.isCollapsed !== false) focusItem(id);
    };
    element.addEventListener('click', onClick);
    return () => {
      element.removeEventListener('click', onClick);
    };
  });

  return (
    <>
      <div ref={container} className="reader-content" />
      {pending ? (
        <div
          role="toolbar"
          aria-label={t('highlights.toolbarLabel')}
          className="reader-chrome fixed z-40 flex -translate-x-1/2 gap-1 rounded-full border p-1 shadow-lg"
          style={{ top: pending.top, left: pending.left }}
        >
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              // Keep the text selected while clicking.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                highlightSelection(color);
              }}
              disabled={create.isPending}
              className={`hl-${color} size-8 rounded-full border border-black/10`}
            >
              <span className="sr-only">
                {t('highlights.highlightAs', { color: t(`highlights.colors.${color}`) })}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <ErrorAlert error={create.error} />
      {panelOpen ? (
        <HighlightPanel
          items={anchored}
          onClose={() => {
            onPanelChange(false);
          }}
          onJump={(id) => {
            const mark = container.current?.querySelector<HTMLElement>(
              `mark[data-highlight="${id}"]`,
            );
            if (!mark) return;
            mark.scrollIntoView({ block: 'center' });
            mark.tabIndex = -1;
            mark.focus();
          }}
          onChanged={refresh}
          onAnnounce={onAnnounce}
        />
      ) : null}
    </>
  );
}

function HighlightPanel({
  items,
  onClose,
  onJump,
  onChanged,
  onAnnounce,
}: {
  items: { item: Highlight; range: { start: number; end: number } | null }[];
  onClose: () => void;
  onJump: (id: string) => void;
  onChanged: () => Promise<unknown>;
  onAnnounce: (message: string) => void;
}) {
  const { t } = useTranslation();
  // Escape closes the panel (native listener: dismissal, not an element interaction).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <aside
      aria-label={t('highlights.panelLabel')}
      className="reader-chrome fixed top-12 right-0 bottom-0 z-30 flex w-full max-w-sm flex-col gap-3 overflow-y-auto border-l p-4 shadow-xl"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-sans text-base font-semibold">{t('highlights.title')}</h2>
        <button type="button" onClick={onClose} className="rounded-md border px-2 py-1 text-sm">
          {t('highlights.cancel')}
        </button>
      </div>
      <p className="reader-meta font-sans text-sm">{t('highlights.selectionHint')}</p>
      {items.length === 0 ? <p className="font-sans text-sm">{t('highlights.none')}</p> : null}
      <ul className="flex flex-col gap-4 font-sans">
        {items.map(({ item, range }) => (
          <PanelItem
            key={item.id}
            item={item}
            orphaned={range === null}
            onJump={onJump}
            onChanged={onChanged}
            onAnnounce={onAnnounce}
          />
        ))}
      </ul>
    </aside>
  );
}

function PanelItem({
  item,
  orphaned,
  onJump,
  onChanged,
  onAnnounce,
}: {
  item: Highlight;
  orphaned: boolean;
  onJump: (id: string) => void;
  onChanged: () => Promise<unknown>;
  onAnnounce: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(item.note);
  const update = useMutation({
    mutationFn: (changes: { color?: HighlightColor; note?: string }) =>
      updateHighlight(item.id, changes),
    onSuccess: async () => {
      setEditing(false);
      await onChanged();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteHighlight(item.id),
    onSuccess: async () => {
      await onChanged();
      onAnnounce(t('highlights.deleted'));
    },
  });
  const label = short(item.text);

  return (
    <li
      id={`hl-item-${item.id}`}
      tabIndex={-1}
      className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <blockquote className={`hl-${item.color} rounded px-2 py-1`}>{item.text}</blockquote>
      {orphaned ? <p className="reader-meta text-xs">{t('highlights.orphaned')}</p> : null}
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate({ note });
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('highlights.note')}</span>
            <textarea
              value={note}
              rows={3}
              onChange={(event) => {
                setNote(event.target.value);
              }}
              className="rounded-md border bg-transparent px-2 py-1.5"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-md bg-accent px-3 py-1 text-accent-fg"
              disabled={update.isPending}
            >
              {t('highlights.saveNote')}
            </button>
            <button
              type="button"
              className="rounded-md border px-3 py-1"
              onClick={() => {
                setNote(item.note);
                setEditing(false);
              }}
            >
              {t('highlights.cancel')}
            </button>
          </div>
        </form>
      ) : item.note.trim() !== '' ? (
        <Markdown text={item.note} className="text-sm" />
      ) : null}
      <div role="group" aria-label={t('highlights.color')} className="flex gap-1">
        {HIGHLIGHT_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            aria-pressed={item.color === color}
            onClick={() => {
              update.mutate({ color });
            }}
            className={`hl-${color} size-6 rounded-full border border-black/10 aria-pressed:ring-2 aria-pressed:ring-current`}
          >
            <span className="sr-only">{t(`highlights.colors.${color}`)}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {!orphaned ? (
          <button
            type="button"
            className="underline"
            aria-label={t('highlights.jumpLabel', { text: label })}
            onClick={() => {
              onJump(item.id);
            }}
          >
            {t('highlights.jump')}
          </button>
        ) : null}
        {!editing ? (
          <button
            type="button"
            className="underline"
            onClick={() => {
              setEditing(true);
            }}
          >
            {item.note.trim() === '' ? t('highlights.addNote') : t('highlights.editNote')}
          </button>
        ) : null}
        <button
          type="button"
          className="underline"
          aria-label={t('highlights.deleteLabel', { text: label })}
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate();
          }}
        >
          {t('highlights.delete')}
        </button>
      </div>
      <ErrorAlert error={update.error ?? remove.error} />
    </li>
  );
}
