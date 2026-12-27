import type { CollectionSummary } from '@hort/shared';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { collectionTotals } from '../lib/collection-totals.js';
import { useFloating } from '../lib/use-floating.js';

interface Choice {
  id: string | null;
  label: string;
  meta?: string;
}

interface CollectionSelectProps {
  label: string;
  /** The chosen collection, or null for `noneLabel`. */
  value: string | null;
  onChange: (id: string | null) => void;
  /** The collections to choose from (already filtered by the caller, e.g. no smart lists). */
  collections: readonly CollectionSummary[];
  /** All collections, for the counts with sub-collections; defaults to `collections`. */
  countFrom?: readonly CollectionSummary[];
  /** The first choice, meaning "none" (e.g. "Top level"); omitted: a collection is required. */
  noneLabel?: string;
  hint?: string;
  id?: string;
  /** Shown in the empty field when nothing is chosen (e.g. "Choose…"). */
  placeholder?: string;
  /** The id of an error message: marks the field invalid and describes it with that message. */
  errorId?: string | undefined;
}

/**
 * Chooses one collection by typing part of its path ("tools" finds "Work / Tools") – the single
 * choice counterpart of CollectionPicker, for long lists where a plain select is a scroll through
 * hundreds of paths. ARIA 1.2 combobox with aria-activedescendant: arrow keys choose, Enter picks,
 * Escape closes the list without closing a surrounding dialog.
 */
export function CollectionSelect({
  label,
  value,
  onChange,
  collections,
  countFrom,
  noneLabel,
  hint,
  id,
  placeholder,
  errorId,
}: CollectionSelectProps) {
  const { t } = useTranslation();
  const ownId = useId();
  const inputId = id ?? ownId;
  const listId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  // While the field has focus it is a search box: empty, with the current choice as placeholder.
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const totals = collectionTotals(countFrom ?? collections);
  const current = collections.find((c) => c.id === value);
  const shownLabel = current?.path ?? (value === null ? (noneLabel ?? '') : '');
  const query = editing ? text.trim().toLowerCase() : '';
  const choices: Choice[] = [
    ...(noneLabel !== undefined && query === '' ? [{ id: null, label: noneLabel }] : []),
    ...collections
      .filter((c) => query === '' || c.path.toLowerCase().includes(query))
      .map((c) => ({ id: c.id, label: c.path, meta: String(totals.get(c.id) ?? c.bookmarkCount) })),
  ];
  const expanded = open && choices.length > 0;
  useFloating(expanded, inputRef, listRef, {
    align: 'start',
    matchWidth: true,
    contentKey: choices.length,
  });
  const optionId = (index: number) => `${listId}-${String(index)}`;

  const close = () => {
    setOpen(false);
    setText('');
    setActive(-1);
  };
  const pick = (choice: Choice) => {
    onChange(choice.id);
    close();
  };

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (choices.length === 0) return;
      const last = choices.length - 1;
      setActive((index) =>
        event.key === 'ArrowDown' ? (index < last ? index + 1 : 0) : index > 0 ? index - 1 : last,
      );
      return;
    }
    if (event.key === 'Enter') {
      const choice = expanded
        ? (choices[active] ?? (text.trim() !== '' ? choices[0] : undefined))
        : undefined;
      if (choice) {
        event.preventDefault();
        pick(choice);
      }
      // Otherwise Enter submits the form as usual.
      return;
    }
    if (event.key === 'Escape' && (expanded || text !== '')) {
      // Close the list only; do not close the surrounding dialog.
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        {...(hint || errorId
          ? { 'aria-describedby': [errorId, hint ? hintId : undefined].filter(Boolean).join(' ') }
          : {})}
        {...(errorId ? { 'aria-invalid': true } : {})}
        {...(editing
          ? { placeholder: shownLabel || placeholder }
          : placeholder
            ? { placeholder }
            : {})}
        {...(expanded && active >= 0 && choices[active]
          ? { 'aria-activedescendant': optionId(active) }
          : {})}
        autoComplete="off"
        value={editing ? text : shownLabel}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => {
          setEditing(true);
          setText('');
          setOpen(true);
        }}
        onClick={() => {
          setOpen(true);
        }}
        onBlur={() => {
          close();
          setEditing(false);
        }}
        className="rounded-md border border-border-field bg-surface px-2 py-1.5 text-base sm:text-sm"
      />
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={t('collections.suggestions')}
        hidden={!expanded}
        className="absolute z-50 max-h-60 overflow-auto rounded-md border border-border bg-surface py-1 shadow-lg"
      >
        {choices.map((choice, index) => (
          // Keyboard use goes through the input (aria-activedescendant); the mouse handler is extra.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <div
            key={choice.id ?? ''}
            id={optionId(index)}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            // Keep focus in the input while clicking an option.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              pick(choice);
            }}
            className={`flex cursor-pointer justify-between gap-4 px-3 py-1.5 text-sm aria-selected:bg-accent aria-selected:text-accent-fg ${choice.id === value ? 'font-semibold' : ''}`}
          >
            <span className="wrap-anywhere">{choice.label}</span>
            {choice.meta ? (
              <span className="text-muted" aria-hidden="true">
                {choice.meta}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      {hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
