import type { CollectionSummary } from '@hort/shared';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface CollectionChecklistProps {
  collections: CollectionSummary[];
  value: string[];
  onChange: (ids: string[]) => void;
}

/** Checkboxes for the collections (full paths), with a filter for long lists. */
export function CollectionChecklist({ collections, value, onChange }: CollectionChecklistProps) {
  const { t } = useTranslation();
  const id = useId();
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  // Selected collections stay visible whatever the filter says.
  const shown = collections.filter(
    (c) => value.includes(c.id) || needle === '' || c.path.toLowerCase().includes(needle),
  );

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium">{t('extension.collections')}</legend>
      {collections.length === 0 ? (
        <p className="text-xs text-muted">{t('extension.noCollections')}</p>
      ) : (
        <>
          {collections.length > 8 ? (
            <input
              type="search"
              aria-label={t('extension.collectionsFilter')}
              placeholder={t('extension.collectionsFilter')}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
              }}
              className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
            />
          ) : null}
          <div className="flex max-h-32 flex-col gap-0.5 overflow-y-auto rounded-md border border-border p-1">
            {shown.map((collection) => (
              <label
                key={collection.id}
                htmlFor={`${id}-${collection.id}`}
                // Rows of at least 28 px keep the checkboxes apart (WCAG 2.5.8 target size).
                className="flex min-h-7 items-center gap-2 rounded px-1 text-sm hover:bg-bg"
              >
                <input
                  id={`${id}-${collection.id}`}
                  type="checkbox"
                  checked={value.includes(collection.id)}
                  onChange={(event) => {
                    onChange(
                      event.target.checked
                        ? [...value, collection.id]
                        : value.filter((other) => other !== collection.id),
                    );
                  }}
                />
                <span className="truncate">{collection.path}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </fieldset>
  );
}
