import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useFloating } from '../lib/use-floating.js';

export interface ChipOption {
  key: string;
  label: string;
  /** Extra text on the right of the option (e.g. a count), hidden from screen readers. */
  meta?: string;
}

interface ChipComboboxProps {
  label: string;
  hint: string;
  chipsLabel: string;
  suggestionsLabel: string;
  removeLabel: (label: string) => string;
  selected: ChipOption[];
  /** Suggestions for the current text; already selected options are filtered out here. */
  options: ChipOption[];
  onTextChange: (text: string) => void;
  onOpenChange?: (open: boolean) => void;
  onPick: (option: ChipOption) => void;
  onRemove: (key: string) => void;
  /** Free text committed with Enter/comma (split at commas); omitted: only options can be picked. */
  onCreate?: (names: string[]) => void;
  maxLength?: number;
  /**
   * Suggestions push the content below down instead of covering it (short dialogs); they show
   * only while typing.
   */
  inlineSuggestions?: boolean;
  /** Under the suggestions: that more options match than are shown (and how to reach them). */
  more?: string | undefined;
}

/** Splits typed or pasted text into names ("a, b" → ["a", "b"]). */
export function splitNames(text: string, maxLength = 200): string[] {
  return text
    .split(',')
    .map((part) => part.trim().replace(/\s+/g, ' ').slice(0, maxLength))
    .filter((part) => part !== '');
}

/**
 * Multi-select as removable chips plus a combobox with suggestions (ARIA 1.2 combobox pattern
 * with aria-activedescendant). Arrow keys choose, Enter (or comma, with `onCreate`) adds,
 * Backspace in the empty field removes the last chip, Escape closes the suggestions without
 * closing a surrounding dialog.
 */
export function ChipCombobox({
  label,
  hint,
  chipsLabel,
  suggestionsLabel,
  removeLabel,
  selected,
  options: allOptions,
  onTextChange,
  onOpenChange,
  onPick,
  onRemove,
  onCreate,
  maxLength = 200,
  inlineSuggestions = false,
  more,
}: ChipComboboxProps) {
  const inputId = useId();
  const listId = useId();
  const hintId = useId();
  const moreId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [text, setTextState] = useState('');
  const [open, setOpenState] = useState(false);
  const [active, setActive] = useState(-1);

  const selectedKeys = new Set(selected.map((option) => option.key));
  const options = allOptions.filter((option) => !selectedKeys.has(option.key));
  // Inline suggestions only show while typing, so the layout does not jump after adding a chip.
  const expanded = open && options.length > 0 && (!inlineSuggestions || text.trim() !== '');
  // Inline suggestions are part of the field; the others float under (or above) it.
  useFloating(expanded && !inlineSuggestions, fieldRef, listRef, {
    align: 'start',
    matchWidth: true,
    contentKey: options.length,
  });

  const setText = (value: string) => {
    setTextState(value);
    onTextChange(value);
  };
  const setOpen = (value: boolean) => {
    setOpenState(value);
    onOpenChange?.(value);
  };
  const pick = (option: ChipOption) => {
    onPick(option);
    setText('');
    setActive(-1);
    // Close the list after a choice so it does not cover what comes next (e.g. Save); typing,
    // the arrow keys or a click on the field open it again.
    setOpen(false);
  };
  const create = (names: string[]) => {
    if (onCreate && names.length > 0) onCreate(names);
    setText('');
    setActive(-1);
  };

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (options.length === 0) return;
      const last = options.length - 1;
      setActive((current) =>
        event.key === 'ArrowDown'
          ? current < last
            ? current + 1
            : 0
          : current > 0
            ? current - 1
            : last,
      );
      return;
    }
    if (event.key === 'Enter' || (event.key === ',' && onCreate)) {
      const option = expanded && active >= 0 ? options[active] : undefined;
      if (option) {
        event.preventDefault();
        pick(option);
      } else if (text.trim() !== '') {
        event.preventDefault();
        // Without free text, Enter picks the only (or first) suggestion.
        if (onCreate) create(splitNames(text, maxLength));
        else if (options[0]) pick(options[0]);
      }
      // Enter in an empty field submits the form as usual.
      return;
    }
    if (event.key === 'Escape' && expanded) {
      // Close the suggestions only; do not close the surrounding dialog.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActive(-1);
      return;
    }
    const lastChip = selected.at(-1);
    if (event.key === 'Backspace' && text === '' && lastChip) onRemove(lastChip.key);
  }

  const activeOption =
    expanded && active >= 0 && active < options.length ? options[active] : undefined;
  const optionId = (option: ChipOption) =>
    `${listId}-${String(options.findIndex((o) => o.key === option.key))}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      {/* A field edge like the plain inputs (WCAG 1.4.11; review 3, N-K15). */}
      <div
        ref={fieldRef}
        className="relative flex flex-wrap items-center gap-1.5 rounded-md border border-border-field bg-surface px-2 py-1.5 focus-within:ring-2 focus-within:ring-accent"
      >
        {selected.length > 0 ? (
          <ul aria-label={chipsLabel} className="flex flex-wrap gap-1.5">
            {selected.map((option) => (
              <li
                key={option.key}
                className="flex items-center gap-1 rounded bg-bg py-0.5 pr-0.5 pl-2 text-sm"
              >
                {option.label}
                <button
                  type="button"
                  aria-label={removeLabel(option.label)}
                  onClick={() => {
                    onRemove(option.key);
                    inputRef.current?.focus();
                  }}
                  className="rounded px-1 text-muted hover:bg-border hover:text-fg"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <input
          ref={inputRef}
          id={inputId}
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={more && expanded ? `${hintId} ${moreId}` : hintId}
          {...(activeOption ? { 'aria-activedescendant': optionId(activeOption) } : {})}
          autoComplete="off"
          value={text}
          maxLength={maxLength * 10}
          onChange={(event) => {
            const next = event.target.value;
            // Pasting "a, b, c" adds the complete names right away.
            if (onCreate && next.includes(',')) {
              const parts = next.split(',');
              const rest = parts.pop() ?? '';
              create(splitNames(parts.join(','), maxLength));
              setText(rest.trimStart());
            } else {
              setText(next);
            }
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => {
            setOpen(true);
          }}
          onClick={() => {
            setOpen(true);
          }}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          className="min-w-32 flex-1 bg-transparent py-0.5 text-base outline-none"
        />
        <div
          ref={listRef}
          hidden={!expanded}
          className={
            inlineSuggestions
              ? '-mx-2 -mb-1.5 basis-[calc(100%+1rem)] border-t border-border'
              : 'absolute top-full right-0 left-0 z-50 mt-1 rounded-md border border-border bg-surface shadow-lg'
          }
        >
          <div
            id={listId}
            role="listbox"
            aria-label={suggestionsLabel}
            className={`${inlineSuggestions ? 'max-h-48' : 'max-h-60'} overflow-auto py-1`}
          >
            {options.map((option, index) => (
              // Keyboard use goes through the input (aria-activedescendant); the mouse handler is extra.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <div
                key={option.key}
                id={`${listId}-${String(index)}`}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                // Keep focus in the input while clicking an option.
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  pick(option);
                }}
                className="flex cursor-pointer justify-between gap-4 px-3 py-1.5 text-sm aria-selected:bg-accent aria-selected:text-accent-fg"
              >
                <span>{option.label}</span>
                {option.meta ? (
                  <span className="text-muted" aria-hidden="true">
                    {option.meta}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
          {more ? (
            <p id={moreId} className="border-t border-border px-3 py-1.5 text-sm text-muted">
              {more}
            </p>
          ) : null}
        </div>
      </div>
      <p id={hintId} className="text-sm text-muted">
        {hint}
      </p>
    </div>
  );
}
