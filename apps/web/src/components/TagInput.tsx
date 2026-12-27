import { TAG_NAME_MAX, tagKey } from '@hort/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { coarsePointer } from '../lib/pointer.js';
import { tagSuggestQuery } from '../api/tags.js';
import { useDebounced } from '../lib/use-debounced.js';
import { ChipCombobox } from './ChipCombobox.js';

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  /** See ChipCombobox: suggestions in the flow instead of an overlay. */
  inlineSuggestions?: boolean;
}

/** Suggestions shown at once; the list scrolls, typing more narrows it down. */
const SHOWN = 20;

/** Tag editor with suggestions from existing tags; new tags are created by typing them. */
export function TagInput({ value, onChange, inlineSuggestions = false }: TagInputProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const query = useDebounced(text.trim(), 150);
  const suggestions = useQuery({
    // One more than shown: then there are more to say so.
    ...tagSuggestQuery(query, SHOWN + 1),
    enabled: open,
    placeholderData: keepPreviousData,
  });

  const items = suggestions.data?.items ?? [];

  const add = (names: string[]) => {
    const next = [...value];
    const keys = new Set(next.map(tagKey));
    for (const name of names) {
      if (keys.has(tagKey(name))) continue;
      keys.add(tagKey(name));
      next.push(name);
    }
    if (next.length !== value.length) onChange(next);
  };

  return (
    <ChipCombobox
      label={t('tags.label')}
      hint={t(coarsePointer() ? 'tags.hintTouch' : 'tags.hint')}
      chipsLabel={t('tags.selected')}
      suggestionsLabel={t('tags.suggestions')}
      removeLabel={(name) => t('tags.remove', { name })}
      selected={value.map((name) => ({ key: tagKey(name), label: name }))}
      more={items.length > SHOWN ? t('tags.moreSuggestions', { count: SHOWN }) : undefined}
      options={items.slice(0, SHOWN).map((tag) => ({
        key: tagKey(tag.name),
        label: tag.name,
        meta: String(tag.count),
      }))}
      onTextChange={setText}
      onOpenChange={setOpen}
      onPick={(option) => {
        add([option.label]);
      }}
      onRemove={(key) => {
        onChange(value.filter((name) => tagKey(name) !== key));
      }}
      onCreate={add}
      maxLength={TAG_NAME_MAX}
      inlineSuggestions={inlineSuggestions}
    />
  );
}
