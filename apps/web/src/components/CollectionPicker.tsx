import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { coarsePointer } from '../lib/pointer.js';
import { collectionsQuery, isSmartList } from '../api/collections.js';
import { ChipCombobox } from './ChipCombobox.js';

const MAX_OPTIONS = 50;

interface CollectionPickerProps {
  /** Selected collection ids. */
  value: string[];
  onChange: (ids: string[]) => void;
}

/** Chooses existing collections by typing part of their path ("tools" finds "Work / Tools"). */
export function CollectionPicker({ value, onChange }: CollectionPickerProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const collections = (useQuery(collectionsQuery).data ?? []).filter((c) => !isSmartList(c));
  const byId = new Map(collections.map((c) => [c.id, c]));
  const query = text.trim().toLowerCase();
  const matches = (
    query === '' ? collections : collections.filter((c) => c.path.toLowerCase().includes(query))
  ).slice(0, MAX_OPTIONS);

  return (
    <ChipCombobox
      label={t('collections.label')}
      hint={
        collections.length === 0
          ? t('collections.pickerNone')
          : t(coarsePointer() ? 'collections.pickerHintTouch' : 'collections.pickerHint')
      }
      chipsLabel={t('collections.selected')}
      suggestionsLabel={t('collections.suggestions')}
      removeLabel={(path) => t('collections.remove', { path })}
      selected={value.map((id) => ({ key: id, label: byId.get(id)?.path ?? '…' }))}
      options={matches.map((c) => ({ key: c.id, label: c.path, meta: String(c.bookmarkCount) }))}
      onTextChange={setText}
      onPick={(option) => {
        if (!value.includes(option.key)) onChange([...value, option.key]);
      }}
      onRemove={(id) => {
        onChange(value.filter((selected) => selected !== id));
      }}
    />
  );
}
