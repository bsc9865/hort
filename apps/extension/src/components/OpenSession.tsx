import type { CollectionSummary } from '@hort/shared';
import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { HortClient } from '../lib/client.js';
import { ErrorMessage } from './ErrorMessage.js';

interface OpenSessionProps {
  client: HortClient;
  openWindow: (urls: string[]) => void;
  onBack: () => void;
  onDone: () => void;
}

/**
 * Restores a saved tab session (ADR 0062): the links of a collection – e.g. one made with
 * "Save all tabs" – open as tabs of a new window.
 */
export function OpenSession({ client, openWindow, onBack, onDone }: OpenSessionProps) {
  const { t } = useTranslation();
  const selectId = useId();
  const [collections, setCollections] = useState<CollectionSummary[] | null>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    let active = true;
    client.collections().then(
      (list) => {
        if (active) setCollections(list);
      },
      (caught: unknown) => {
        if (active) setError(caught);
      },
    );
    return () => {
      active = false;
    };
  }, [client]);

  const chosen = selected !== '' ? selected : (collections?.[0]?.id ?? '');
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!chosen) return;
    setBusy(true);
    setError(null);
    setEmpty(false);
    client
      .collectionUrls(chosen)
      .then((urls) => {
        if (urls.length === 0) {
          setEmpty(true);
          return;
        }
        openWindow(urls);
        onDone();
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">{t('extension.openSessionTitle')}</h2>
      {error ? <ErrorMessage error={error} /> : null}
      {collections?.length === 0 ? (
        <p className="text-sm text-muted">{t('extension.openSessionNone')}</p>
      ) : null}
      {collections && collections.length > 0 ? (
        <>
          <label htmlFor={selectId} className="text-sm font-medium">
            {t('extension.openSessionCollection')}
          </label>
          <select
            id={selectId}
            value={chosen}
            onChange={(event) => {
              setSelected(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.path} ({collection.bookmarkCount})
              </option>
            ))}
          </select>
          {empty ? (
            <p role="status" className="text-sm text-muted">
              {t('extension.openSessionEmpty')}
            </p>
          ) : null}
        </>
      ) : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || !chosen}
          className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg disabled:opacity-60"
        >
          {t('extension.openSessionSubmit')}
        </button>
        <button
          type="button"
          onClick={onBack}
          className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface"
        >
          {t('extension.back')}
        </button>
      </div>
    </form>
  );
}
