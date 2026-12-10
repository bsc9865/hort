import { isCollectionIcon } from '@hort/shared';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** A choice of common symbols; any other emoji can be typed in. */
export const ICON_CHOICES = [
  '📁',
  '📚',
  '💼',
  '🏠',
  '🛒',
  '🍳',
  '🎵',
  '🎬',
  '📷',
  '🎮',
  '✈️',
  '🚗',
  '🏥',
  '💰',
  '📈',
  '🧾',
  '🎓',
  '📰',
  '💡',
  '🔧',
  '💻',
  '📱',
  '🌐',
  '🔒',
  '⚙️',
  '🧪',
  '🧠',
  '❤️',
  '⭐',
  '🎨',
  '📝',
  '📌',
  '🌱',
  '🐾',
  '⚽',
  '🎁',
  '📻',
  '🗺️',
  '☁️',
  '🔖',
  '👶',
  '🧩',
] as const;

/**
 * A collection's symbol: none, one of the common ones (radio buttons – one tab stop, arrow keys
 * move), or any emoji typed in.
 */
export function IconPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (icon: string | null) => void;
}) {
  const { t } = useTranslation();
  const name = useId();
  const customId = useId();
  const custom = value !== null && !(ICON_CHOICES as readonly string[]).includes(value);
  const [text, setText] = useState(custom ? value : '');
  const option =
    'flex size-10 cursor-pointer items-center justify-center rounded-lg border border-transparent text-xl hover:bg-surface-muted has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:ring-2 has-focus-visible:ring-focus';
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t('collections.icon')}</legend>
      <div className="flex flex-wrap gap-1">
        {/* A pill, not a circle: the word does not fit into one ("Keins"). */}
        <label className={`${option.replace('size-10', 'h-10 px-3')} text-sm text-muted`}>
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={value === null}
            onChange={() => {
              onChange(null);
            }}
          />
          {t('collections.iconNone')}
        </label>
        {ICON_CHOICES.map((icon) => (
          <label key={icon} className={option}>
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === icon}
              onChange={() => {
                onChange(icon);
              }}
            />
            {icon}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={customId} className="text-sm text-fg-secondary">
          {t('collections.iconCustom')}
        </label>
        <input
          id={customId}
          value={text}
          maxLength={16}
          onChange={(event) => {
            const next = event.target.value.trim();
            setText(event.target.value);
            if (isCollectionIcon(next)) onChange(next);
            else if (next === '' && custom) onChange(null);
          }}
          className="w-20 rounded-md border border-border bg-surface px-2 py-1.5 text-center text-lg"
        />
      </div>
    </fieldset>
  );
}
