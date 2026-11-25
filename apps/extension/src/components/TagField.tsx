import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface TagFieldProps {
  value: string[];
  onChange: (tags: string[]) => void;
  /** Existing tag names offered as suggestions. */
  suggestions: string[];
}

const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Tag chips with a text field; suggestions come from a native datalist (accessible, small). */
export function TagField({ value, onChange, suggestions }: TagFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState('');

  const add = (raw: string) => {
    const names = raw
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name !== '');
    const next = [...value];
    for (const name of names) if (!next.some((tag) => sameTag(tag, name))) next.push(name);
    if (next.length !== value.length) onChange(next);
    setText('');
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-input`} className="text-sm font-medium">
        {t('extension.tags')}
      </label>
      {value.length > 0 ? (
        <ul aria-label={t('extension.selectedTags')} className="flex flex-wrap gap-1">
          {value.map((tag) => (
            <li
              key={tag}
              className="flex items-center gap-1 rounded-full border border-border bg-surface py-0.5 pr-1 pl-2 text-xs"
            >
              {tag}
              <button
                type="button"
                aria-label={t('extension.removeTag', { name: tag })}
                className="flex min-h-6 min-w-6 items-center justify-center rounded-full hover:bg-bg"
                onClick={() => {
                  onChange(value.filter((other) => other !== tag));
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        id={`${id}-input`}
        list={`${id}-list`}
        value={text}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        onChange={(event) => {
          const next = event.target.value;
          if (next.includes(',')) add(next);
          else setText(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !(event.ctrlKey || event.metaKey) && text.trim() !== '') {
            event.preventDefault();
            add(text);
          } else if (event.key === 'Backspace' && text === '' && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => {
          if (text.trim() !== '') add(text);
        }}
        className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
      />
      <datalist id={`${id}-list`}>
        {suggestions
          .filter((name) => !value.some((tag) => sameTag(tag, name)))
          .map((name) => (
            <option key={name} value={name} />
          ))}
      </datalist>
      <p id={`${id}-hint`} className="text-xs text-muted">
        {t('extension.tagsHint')}
      </p>
    </div>
  );
}
