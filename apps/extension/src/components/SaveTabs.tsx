import type { CollectionSummary, CreateBookmarksBatchResponse } from '@hort/shared';
import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { HortClient } from '../lib/client.js';
import { ErrorMessage } from './ErrorMessage.js';
import type { Tab } from './Popup.js';
import { TagField } from './TagField.js';

/** Most tabs saved at once (the server's batch limit). */
const MAX_TABS = 100;

interface Loaded {
  tabs: Tab[];
  saved: Map<string, string>;
  tags: string[];
  collections: CollectionSummary[];
}

/** Only web pages, each address once (the first tab wins). */
export function savableTabs(tabs: Tab[]): Tab[] {
  const seen = new Set<string>();
  return tabs
    .filter((tab) => /^https?:\/\//i.test(tab.url))
    .filter((tab) => {
      if (seen.has(tab.url)) return false;
      seen.add(tab.url);
      return true;
    })
    .slice(0, MAX_TABS);
}

interface SaveTabsProps {
  client: HortClient;
  windowTabs: () => Promise<Tab[]>;
  onBack: () => void;
  onDone: () => void;
}

/** "Save all tabs": every web page of the current window into Hort at once (ADR 0031). */
export function SaveTabs({ client, windowTabs, onBack, onDone }: SaveTabsProps) {
  const { t } = useTranslation();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<Loaded> => {
      const tabs = savableTabs(await windowTabs());
      const [saved, tags, collections] = await Promise.all([
        client.lookupMany(tabs.map((tab) => tab.url)),
        client.tagNames(),
        client.collections(),
      ]);
      return { tabs, saved, tags, collections };
    };
    load().then(
      (next) => {
        if (active) setData(next);
      },
      (caught: unknown) => {
        if (active) setError(caught);
      },
    );
    return () => {
      active = false;
    };
  }, [client, windowTabs]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t('extension.tabsTitle')}</h2>
        <button type="button" onClick={onBack} className="text-sm text-muted underline">
          {t('extension.back')}
        </button>
      </div>
      <ErrorMessage error={error} />
      {!data && !error ? (
        <p role="status" className="text-sm text-muted">
          {t('extension.loading')}
        </p>
      ) : null}
      {data?.tabs.length === 0 ? <p className="text-sm">{t('extension.tabsNone')}</p> : null}
      {data && data.tabs.length > 0 ? (
        <SaveTabsForm data={data} client={client} onDone={onDone} />
      ) : null}
    </div>
  );
}

function SaveTabsForm({
  data,
  client,
  onDone,
}: {
  data: Loaded;
  client: HortClient;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [selected, setSelected] = useState(
    () => new Set(data.tabs.filter((tab) => !data.saved.has(tab.url)).map((tab) => tab.url)),
  );
  const [tags, setTags] = useState<string[]>([]);
  const [mode, setMode] = useState<'new' | 'existing' | 'none'>('new');
  const [name, setName] = useState(() =>
    t('extension.tabsCollectionDefault', {
      date: new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date()),
    }),
  );
  const [collectionId, setCollectionId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<CreateBookmarksBatchResponse | null>(null);
  const count = selected.size;
  const invalid =
    count === 0 ||
    (mode === 'new' && name.trim() === '') ||
    (mode === 'existing' && collectionId === '');

  useEffect(() => {
    if (!result) return undefined;
    const timer = window.setTimeout(onDone, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [result, onDone]);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalid) return;
    setSaving(true);
    setError(null);
    try {
      setResult(
        await client.createBatch({
          items: data.tabs
            .filter((tab) => selected.has(tab.url))
            .map((tab) => ({ url: tab.url, title: tab.title.slice(0, 500) })),
          ...(tags.length > 0 ? { tags } : {}),
          ...(mode === 'new' ? { newCollectionName: name.trim() } : {}),
          ...(mode === 'existing' ? { collectionIds: [collectionId] } : {}),
          source: 'extension',
        }),
      );
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <p role="status" className="rounded-md border border-accent p-3 text-sm">
        {t('extension.tabsSaved', { count: result.createdIds.length })}
        {result.skipped > 0 ? ` ${t('extension.tabsSkipped', { count: result.skipped })}` : ''}
      </p>
    );
  }

  const toggle = (url: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(url);
    else next.delete(url);
    setSelected(next);
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      className="flex flex-col gap-3"
    >
      <ErrorMessage error={error} />
      <div className="flex gap-3 text-xs">
        <button
          type="button"
          className="underline"
          onClick={() => {
            setSelected(new Set(data.tabs.map((tab) => tab.url)));
          }}
        >
          {t('extension.tabsSelectAll')}
        </button>
        <button
          type="button"
          className="underline"
          onClick={() => {
            setSelected(new Set());
          }}
        >
          {t('extension.tabsSelectNone')}
        </button>
      </div>
      <ul
        aria-label={t('extension.tabsListLabel')}
        className="flex max-h-52 flex-col gap-0.5 overflow-y-auto rounded-md border border-border p-1"
      >
        {data.tabs.map((tab) => {
          const already = data.saved.has(tab.url);
          return (
            <li key={tab.url}>
              <label className="flex min-h-7 items-center gap-2 rounded px-1 text-sm hover:bg-surface">
                <input
                  type="checkbox"
                  checked={selected.has(tab.url)}
                  onChange={(event) => {
                    toggle(tab.url, event.target.checked);
                  }}
                />
                <span className="min-w-0 flex-1 truncate" title={tab.url}>
                  {tab.title || tab.url}
                </span>
                {already ? (
                  <span className="shrink-0 text-xs text-muted">
                    {t('extension.tabsAlreadySaved')}
                  </span>
                ) : null}
              </label>
            </li>
          );
        })}
      </ul>
      <TagField value={tags} onChange={setTags} suggestions={data.tags} />
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-medium">{t('extension.tabsCollection')}</legend>
        {(['new', 'existing', 'none'] as const)
          .filter((value) => value !== 'existing' || data.collections.length > 0)
          .map((value) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="tabs-collection"
                checked={mode === value}
                onChange={() => {
                  setMode(value);
                }}
              />
              {value === 'new'
                ? t('extension.tabsCollectionNew')
                : value === 'existing'
                  ? t('extension.tabsCollectionExisting')
                  : t('extension.tabsCollectionNone')}
            </label>
          ))}
      </fieldset>
      {mode === 'new' ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-name`} className="text-sm font-medium">
            {t('extension.tabsCollectionName')}
          </label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={200}
            onChange={(event) => {
              setName(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          />
        </div>
      ) : null}
      {mode === 'existing' ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-collection`} className="text-sm font-medium">
            {t('extension.tabsCollectionPick')}
          </label>
          <select
            id={`${id}-collection`}
            value={collectionId}
            onChange={(event) => {
              setCollectionId(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            <option value="">—</option>
            {data.collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.path}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <button
        type="submit"
        disabled={saving || invalid}
        className="self-end rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:brightness-95 disabled:opacity-60"
      >
        {saving ? t('extension.saving') : t('extension.tabsSave', { count })}
      </button>
    </form>
  );
}
