import { TAG_NAME_MAX, tagKey } from '@hort/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { tagSuggestQuery } from '../api/tags.js';
import { useDebounced } from '../lib/use-debounced.js';

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
}

/** Splits typed or pasted text into tag names ("a, b" → ["a", "b"]). */
function splitNames(text: string): string[] {
  return text
    .split(',')
    .map((part) => part.trim().replace(/\s+/g, ' ').slice(0, TAG_NAME_MAX))
    .filter((part) => part !== '');
}

/**
 * Tag editor: selected tags as removable chips plus a combobox with suggestions from existing
 * tags (ARIA 1.2 combobox pattern). Enter or comma adds, Backspace in the empty field removes
 * the last tag, Escape closes the suggestions.
 */
export function TagInput({ value, onChange }: TagInputProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const listId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const query = useDebounced(text.trim(), 150);
  const suggestions = useQuery({
    ...tagSuggestQuery(query),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const selected = new Set(value.map(tagKey));
  const options = (suggestions.data?.items ?? []).filter((tag) => !selected.has(tagKey(tag.name)));
  const expanded = open && options.length > 0;

  const add = (names: string[]) => {
    const next = [...value];
    const keys = new Set(next.map(tagKey));
    for (const name of names) {
      if (keys.has(tagKey(name))) continue;
      keys.add(tagKey(name));
      next.push(name);
    }
    if (next.length !== value.length) onChange(next);
    setText('');
    setActive(-1);
  };
  const remove = (name: string) => {
    onChange(value.filter((tag) => tag !== name));
    inputRef.current?.focus();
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
    if (event.key === 'Enter' || event.key === ',') {
      const option = expanded && active >= 0 ? options[active] : undefined;
      if (option) {
        event.preventDefault();
        add([option.name]);
      } else if (text.trim() !== '') {
        event.preventDefault();
        add(splitNames(text));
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
    if (event.key === 'Backspace' && text === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  }

  const activeOption =
    expanded && active >= 0 && active < options.length ? options[active] : undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-sm font-medium">
        {t('tags.label')}
      </label>
      <div className="relative flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1.5 focus-within:ring-2 focus-within:ring-accent">
        {value.length > 0 ? (
          <ul aria-label={t('tags.selected')} className="flex flex-wrap gap-1.5">
            {value.map((name) => (
              <li
                key={name}
                className="flex items-center gap-1 rounded bg-bg py-0.5 pr-0.5 pl-2 text-sm"
              >
                {name}
                <button
                  type="button"
                  aria-label={t('tags.remove', { name })}
                  onClick={() => {
                    remove(name);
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
          aria-describedby={hintId}
          {...(activeOption ? { 'aria-activedescendant': `${listId}-${activeOption.id}` } : {})}
          autoComplete="off"
          value={text}
          maxLength={TAG_NAME_MAX * 10}
          onChange={(event) => {
            const next = event.target.value;
            // Pasting "a, b, c" adds the complete names right away.
            if (next.includes(',')) {
              const parts = next.split(',');
              const rest = parts.pop() ?? '';
              add(splitNames(parts.join(',')));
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
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          className="min-w-32 flex-1 bg-transparent py-0.5 text-base outline-none"
        />
        <div
          id={listId}
          role="listbox"
          aria-label={t('tags.suggestions')}
          hidden={!expanded}
          className="absolute top-full right-0 left-0 z-50 mt-1 max-h-60 overflow-auto rounded-md border border-border bg-surface py-1 shadow-lg"
        >
          {options.map((tag, index) => (
            // Keyboard use goes through the input (aria-activedescendant); the mouse handler is extra.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              key={tag.id}
              id={`${listId}-${tag.id}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              // Keep focus in the input while clicking an option.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                add([tag.name]);
              }}
              className="flex cursor-pointer justify-between gap-4 px-3 py-1.5 text-sm aria-selected:bg-accent aria-selected:text-accent-fg"
            >
              <span>{tag.name}</span>
              <span className="text-muted" aria-hidden="true">
                {tag.count}
              </span>
            </div>
          ))}
        </div>
      </div>
      <p id={hintId} className="text-sm text-muted">
        {t('tags.hint')}
      </p>
    </div>
  );
}
