import type { CollectionSummary } from '@hort/shared';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { runSync, type BookmarksApi, type SyncConfig } from '../lib/bookmark-sync.js';
import type { HortClient } from '../lib/client.js';
import type { Connection } from '../lib/settings.js';
import { ErrorMessage } from './ErrorMessage.js';

export interface BookmarkSyncDeps {
  load: () => Promise<SyncConfig | null>;
  save: (config: SyncConfig | null) => Promise<void>;
  /** Asks for the optional "bookmarks" permission (in the click handler). */
  requestPermission: () => Promise<boolean>;
  /** Creates a browser bookmarks folder and returns its id. */
  createFolder: (title: string) => Promise<string>;
  api: BookmarksApi;
}

const button =
  'rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface disabled:opacity-60';

/**
 * Two-way sync of a browser bookmarks folder with a Hort collection (ADR 0070); the background
 * worker repeats it every 15 minutes and after changes in the folder.
 */
export function BrowserSync({
  deps,
  connection,
  createClient,
}: {
  deps: BookmarkSyncDeps;
  connection: Connection | null;
  createClient: (connection: Connection) => HortClient;
}) {
  const { t, i18n } = useTranslation();
  const selectId = useId();
  const [config, setConfig] = useState<SyncConfig | null>(null);
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void deps.load().then(setConfig);
  }, [deps]);
  useEffect(() => {
    if (!connection) return;
    createClient(connection)
      .collections()
      .then(setCollections, (caught: unknown) => {
        setError(caught);
      });
  }, [connection, createClient]);

  if (!connection) return null;
  const client = createClient(connection);
  const selected = chosen !== '' ? chosen : (collections[0]?.id ?? '');

  const syncNow = async (current: SyncConfig) => {
    const next = await runSync(client, deps.api, current);
    await deps.save(next);
    setConfig(next);
  };

  const enable = () => {
    const collection = collections.find((c) => c.id === selected);
    if (!collection) return;
    // In the gesture: browsers reject later permission prompts.
    const granted = deps.requestPermission();
    setBusy(true);
    setError(null);
    setNotice(null);
    void (async () => {
      try {
        if (!(await granted)) {
          setNotice(t('extension.syncPermissionDenied'));
          return;
        }
        const folderId = await deps.createFolder(`Hort: ${collection.path}`);
        const fresh: SyncConfig = {
          collectionId: collection.id,
          collectionName: collection.path,
          folderId,
          known: [],
          lastSyncAt: null,
          lastResult: null,
        };
        await deps.save(fresh);
        setConfig(fresh);
        await syncNow(fresh);
      } catch (caught) {
        setError(caught);
      } finally {
        setBusy(false);
      }
    })();
  };

  const run = (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    action()
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <section
      aria-labelledby={`${selectId}-title`}
      className="flex flex-col gap-3 border-t border-border pt-4"
    >
      <h2 id={`${selectId}-title`} className="text-base font-semibold">
        {t('extension.syncTitle')}
      </h2>
      <p className="text-sm text-muted">{t('extension.syncIntro')}</p>
      <ErrorMessage error={error} />
      {notice ? (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      ) : null}
      {config ? (
        <>
          <p className="text-sm">
            {t('extension.syncActive', { collection: config.collectionName })}
          </p>
          <p role="status" className="text-sm text-muted">
            {config.lastSyncAt
              ? t('extension.syncLast', {
                  date: new Intl.DateTimeFormat(i18n.language, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }).format(new Date(config.lastSyncAt)),
                  toHort: config.lastResult?.toHort ?? 0,
                  toBrowser: config.lastResult?.toBrowser ?? 0,
                  removed: config.lastResult?.removed ?? 0,
                })
              : t('extension.syncNever')}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => {
                run(() => syncNow(config));
              }}
            >
              {busy ? t('extension.syncRunning') : t('extension.syncNow')}
            </button>
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => {
                run(async () => {
                  await deps.save(null);
                  setConfig(null);
                });
              }}
            >
              {t('extension.syncStop')}
            </button>
          </div>
        </>
      ) : (
        <>
          <label htmlFor={selectId} className="text-sm font-medium">
            {t('extension.syncCollection')}
          </label>
          <select
            id={selectId}
            value={selected}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.path}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`self-start ${button}`}
            disabled={busy || !selected}
            onClick={enable}
          >
            {t('extension.syncEnable')}
          </button>
        </>
      )}
    </section>
  );
}
