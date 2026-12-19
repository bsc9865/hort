import { isCollectionIcon } from '@hort/shared';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  EMOJI_GROUPS,
  emojiName,
  searchEmoji,
  useEmoji,
  type Emoji,
  type EmojiGroup,
} from '../emoji/emoji.js';
import { isApple } from '../lib/hotkeys.js';

/** A choice of common symbols, shown first; every other emoji is found by name (ADR 0105). */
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

type Shown = 'suggested' | EmojiGroup;

const option =
  'flex size-10 cursor-pointer items-center justify-center rounded-lg border border-transparent text-xl hover:bg-surface-muted has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:ring-2 has-focus-visible:ring-focus';

/**
 * A collection's symbol (ADR 0105): none, a suggested one, one found by name in German or
 * English ("Hund", "dog"), one from a category, or any emoji typed in. The choices are radio
 * buttons – one tab stop, the arrow keys move.
 */
export function IconPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (icon: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const name = useId();
  const searchId = useId();
  const groupId = useId();
  const customId = useId();
  const hintId = useId();
  const emoji = useEmoji();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<Shown>('suggested');
  const known = useMemo(
    () => new Map((emoji.data ?? []).map((entry) => [entry.emoji, entry])),
    [emoji.data],
  );
  const custom =
    value !== null &&
    !(ICON_CHOICES as readonly string[]).includes(value) &&
    !known.has(value) &&
    emoji.isSuccess;
  const [text, setText] = useState(custom ? value : '');

  const searching = query.trim() !== '';
  const choices: { emoji: string; label: string }[] = useMemo(() => {
    const label = (entry: Emoji | undefined, fallback: string) =>
      entry ? emojiName(entry, i18n.resolvedLanguage) : fallback;
    if (searching) {
      return searchEmoji(emoji.data ?? [], query).map((entry) => ({
        emoji: entry.emoji,
        label: label(entry, entry.emoji),
      }));
    }
    if (shown === 'suggested') {
      return ICON_CHOICES.map((icon) => ({ emoji: icon, label: label(known.get(icon), icon) }));
    }
    return (emoji.data ?? [])
      .filter((entry) => entry.group === shown)
      .map((entry) => ({ emoji: entry.emoji, label: label(entry, entry.emoji) }));
  }, [emoji.data, i18n.resolvedLanguage, known, query, searching, shown]);
  const current = value ? known.get(value) : undefined;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t('collections.icon')}</legend>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={searchId} className="sr-only">
          {t('collections.iconSearch')}
        </label>
        <input
          id={searchId}
          type="search"
          value={query}
          placeholder={t('collections.iconSearchPlaceholder')}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
        />
        <label htmlFor={groupId} className="sr-only">
          {t('collections.iconGroup')}
        </label>
        <select
          id={groupId}
          value={shown}
          disabled={searching}
          onChange={(event) => {
            setShown(event.target.value as Shown);
          }}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm disabled:opacity-50"
        >
          <option value="suggested">{t('collections.iconGroups.suggested')}</option>
          {EMOJI_GROUPS.map((group) => (
            <option key={group} value={group}>
              {t(`collections.iconGroups.${group}`)}
            </option>
          ))}
        </select>
      </div>
      <p aria-live="polite" className="text-sm text-muted">
        {value
          ? t('collections.iconChosen', {
              icon: value,
              name: current ? emojiName(current, i18n.resolvedLanguage) : value,
            })
          : t('collections.iconNoneChosen')}
        {searching && emoji.isSuccess
          ? ` · ${t('collections.iconFound', { count: choices.length })}`
          : null}
      </p>
      <div className="flex max-h-56 flex-wrap gap-1 overflow-y-auto">
        {/* A pill, not a circle: the word does not fit into one ("Keins"). */}
        <label
          className={`${option.replace('size-10', 'h-10 px-3').replace('text-xl', 'text-sm')} text-muted`}
        >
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
        {choices.map((choice) => (
          <label key={choice.emoji} className={option} title={choice.label}>
            <input
              type="radio"
              name={name}
              className="sr-only"
              aria-label={`${choice.emoji} ${choice.label}`}
              checked={value === choice.emoji}
              onChange={() => {
                onChange(choice.emoji);
              }}
            />
            <span aria-hidden="true">{choice.emoji}</span>
          </label>
        ))}
        {emoji.isPending && !searching && shown !== 'suggested' ? (
          <p className="p-2 text-sm text-muted">{t('common.loading')}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={customId} className="text-sm text-fg-secondary">
          {t('collections.iconCustom')}
        </label>
        <input
          id={customId}
          value={text}
          maxLength={16}
          aria-describedby={hintId}
          onChange={(event) => {
            const next = event.target.value.trim();
            setText(event.target.value);
            if (isCollectionIcon(next)) onChange(next);
            else if (next === '' && custom) onChange(null);
          }}
          className="w-20 rounded-md border border-border bg-surface px-2 py-1.5 text-center text-lg"
        />
        <p id={hintId} className="text-xs text-muted">
          {t('collections.iconCustomHint', {
            keys: isApple() ? t('collections.iconKeysMac') : t('collections.iconKeysWindows'),
          })}
        </p>
      </div>
    </fieldset>
  );
}
