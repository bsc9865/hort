import { ARCHIVE_PAGE_MAX } from '@hort/shared';
import type { Bookmark, CollectionSummary, Dashboard } from '@hort/shared';
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { HortClient } from '../lib/client.js';
import type { Connection } from '../lib/settings.js';
import { CollectionChecklist } from './CollectionChecklist.js';
import { ErrorMessage } from './ErrorMessage.js';
import { OpenSession } from './OpenSession.js';
import { SaveTabs } from './SaveTabs.js';
import { TagField } from './TagField.js';
import { LogoMark } from './LogoMark.js';

export interface Tab {
  url: string;
  title: string;
}

/** Everything the popup needs from the browser; injected so the popup can be tested. */
export interface PopupDeps {
  loadConnection: () => Promise<Connection | null>;
  currentTab: () => Promise<Tab | null>;
  createClient: (connection: Connection) => HortClient;
  openOptions: () => void;
  openUrl: (url: string) => void;
  close: () => void;
  /** Address and title of every tab in the current window (needs the "tabs" permission). */
  windowTabs: () => Promise<Tab[]>;
  /** Asks for the optional "tabs" permission (must run in a click handler). */
  requestTabsPermission: () => Promise<boolean>;
  /** Opens the addresses as tabs of a new window (no extra permission needed). */
  openWindow: (urls: string[]) => void;
  /** Starts highlighting on the current page (ADR 0071); optional where scripting is missing. */
  highlightPage?: () => Promise<void>;
  /** The current page as the browser shows it (ADR 0095); optional where scripting is missing. */
  pageHtml?: () => Promise<string | null>;
}

interface Loaded {
  client: HortClient;
  connection: Connection;
  tab: Tab;
  existing: Bookmark | null;
  tags: string[];
  collections: CollectionSummary[];
  dashboard: Dashboard;
}

type State =
  | { kind: 'loading' }
  | { kind: 'notConnected' }
  | { kind: 'unsupported'; connection: Connection }
  | { kind: 'failed'; error: unknown }
  | { kind: 'ready'; data: Loaded };

/** How long the confirmation stays before the popup closes. */
const CLOSE_DELAY_MS = 800;

export function Popup({ deps }: { deps: PopupDeps }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: 'loading' });
  // "Save all tabs" view: its client is created once, when the view opens.
  const [tabsClient, setTabsClient] = useState<HortClient | null>(null);
  const [tabsDenied, setTabsDenied] = useState(false);
  // "Open as tabs" view (ADR 0062).
  const [sessionClient, setSessionClient] = useState<HortClient | null>(null);
  const connection =
    state.kind === 'ready'
      ? state.data.connection
      : state.kind === 'unsupported'
        ? state.connection
        : null;

  const openTabs = async () => {
    if (!connection) return;
    const granted = await deps.requestTabsPermission();
    setTabsDenied(!granted);
    if (granted) setTabsClient(deps.createClient(connection));
  };

  useEffect(() => {
    let active = true;
    const load = async (): Promise<State> => {
      const [connection, tab] = await Promise.all([deps.loadConnection(), deps.currentTab()]);
      if (!connection) return { kind: 'notConnected' };
      if (!tab || !/^https?:\/\//i.test(tab.url)) return { kind: 'unsupported', connection };
      const client = deps.createClient(connection);
      // In parallel: the confirmation budget is < 500 ms.
      const [existing, tags, collections, dashboard] = await Promise.all([
        client.lookup(tab.url),
        client.tagNames(),
        client.collections(),
        client.dashboard(),
      ]);
      return {
        kind: 'ready',
        data: { client, connection, tab, existing, tags, collections, dashboard },
      };
    };
    load().then(
      (next) => {
        if (active) setState(next);
      },
      (error: unknown) => {
        if (active) setState({ kind: 'failed', error });
      },
    );
    return () => {
      active = false;
    };
  }, [deps]);

  return (
    <main className="flex w-[22rem] flex-col gap-3 p-4">
      <h1 className="flex items-center gap-2 text-base font-semibold">
        <LogoMark />
        {t('extension.popupTitle')}
      </h1>
      {state.kind === 'loading' ? (
        <p role="status" className="text-sm text-muted">
          {t('extension.loading')}
        </p>
      ) : null}
      {state.kind === 'notConnected' ? (
        <>
          <p className="text-sm">{t('extension.notConnected')}</p>
          <OptionsButton onClick={deps.openOptions} />
        </>
      ) : null}
      {state.kind === 'unsupported' ? (
        <p className="text-sm">{t('extension.unsupportedPage')}</p>
      ) : null}
      {state.kind === 'failed' ? (
        <>
          <ErrorMessage error={state.error} />
          <OptionsButton onClick={deps.openOptions} />
        </>
      ) : null}
      {sessionClient ? (
        <OpenSession
          client={sessionClient}
          openWindow={deps.openWindow}
          onBack={() => {
            setSessionClient(null);
          }}
          onDone={deps.close}
        />
      ) : tabsClient ? (
        <SaveTabs
          client={tabsClient}
          windowTabs={deps.windowTabs}
          onBack={() => {
            setTabsClient(null);
          }}
          onDone={deps.close}
        />
      ) : (
        <>
          {state.kind === 'ready' ? <SaveForm data={state.data} deps={deps} /> : null}
          {state.kind === 'ready' && deps.highlightPage ? (
            <button
              type="button"
              onClick={() => {
                void deps.highlightPage?.().then(deps.close);
              }}
              className="self-start rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface"
            >
              {t('extension.highlightPage')}
            </button>
          ) : null}
          {connection ? (
            <div className="flex flex-col gap-1 border-t border-border pt-3">
              <button
                type="button"
                onClick={() => {
                  void openTabs();
                }}
                className="self-start rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface"
              >
                {t('extension.saveAllTabs')}
              </button>
              <p className="text-xs text-muted">
                {tabsDenied ? t('extension.tabsPermissionDenied') : t('extension.tabsPermission')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSessionClient(deps.createClient(connection));
                }}
                className="mt-2 self-start rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface"
              >
                {t('extension.openSession')}
              </button>
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}

function OptionsButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      className="self-start rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface"
    >
      {t('extension.openSettings')}
    </button>
  );
}

function SaveForm({ data, deps }: { data: Loaded; deps: PopupDeps }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const { client, tab, existing, dashboard } = data;
  const [title, setTitle] = useState(existing?.title ?? tab.title);
  const [tags, setTags] = useState<string[]>(existing?.tags ?? []);
  const [note, setNote] = useState(existing?.note ?? '');
  const [collectionIds, setCollectionIds] = useState<string[]>(
    existing?.collections.map((c) => c.id) ?? [],
  );
  const [status, setStatus] = useState<'active' | 'catalog'>(
    existing?.status === 'catalog' ? 'catalog' : 'active',
  );
  const [groupId, setGroupId] = useState('');
  // Pages behind a login: send the page from this browser to be archived (ADR 0095).
  const [keepAsSeen, setKeepAsSeen] = useState(false);
  const [archiveFailed, setArchiveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const tabs = dashboard.tabs.filter((tabItem) => tabItem.groups.length > 0);

  // Ctrl/Cmd+Enter saves from any field (Enter alone adds tags or new lines).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(deps.close, CLOSE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [done, deps]);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    // Cockpit links are always in the library (the server activates them as well).
    const fields = {
      title: title.trim(),
      note,
      tags,
      collectionIds,
      status: groupId ? ('active' as const) : status,
    };
    try {
      const saved = existing
        ? await client.updateBookmark(existing.id, fields)
        : await client.createBookmark({ url: tab.url, ...fields, source: 'extension' });
      if (groupId) await client.addToGroup(groupId, saved.id);
      if (keepAsSeen && deps.pageHtml) {
        // The bookmark is saved either way; a failed archive copy is only reported.
        try {
          const html = await deps.pageHtml();
          if (html === null || html.length > ARCHIVE_PAGE_MAX) throw new Error('No page');
          await client.archivePage(saved.id, html);
        } catch {
          setArchiveFailed(true);
        }
      }
      setDone(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    return (
      <p role="status" className="rounded-md border border-accent p-3 text-sm">
        {existing ? t('extension.updated') : t('extension.saved')}
        {archiveFailed ? ` ${t('extension.archiveFailed')}` : ''}
      </p>
    );
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      className="flex flex-col gap-3"
    >
      {existing ? (
        <p role="status" className="rounded-md border border-border bg-surface p-2 text-sm">
          {t('extension.alreadySaved', {
            date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
              new Date(existing.createdAt),
            ),
          })}
        </p>
      ) : null}
      <p className="truncate text-xs text-muted" title={tab.url}>
        {tab.url}
      </p>
      <ErrorMessage error={error} />
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          {t('extension.title')}
        </label>
        <input
          id={`${id}-title`}
          value={title}
          maxLength={500}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        />
      </div>
      <TagField value={tags} onChange={setTags} suggestions={data.tags} />
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-note`} className="text-sm font-medium">
          {t('extension.note')}
        </label>
        <textarea
          id={`${id}-note`}
          rows={2}
          value={note}
          placeholder={t('extension.notePlaceholder')}
          onChange={(event) => {
            setNote(event.target.value);
          }}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        />
      </div>
      <CollectionChecklist
        collections={data.collections}
        value={collectionIds}
        onChange={setCollectionIds}
      />
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-sm font-medium">{t('extension.target')}</legend>
        {(['active', 'catalog'] as const).map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="status"
              value={value}
              checked={(groupId ? 'active' : status) === value}
              disabled={value === 'catalog' && groupId !== ''}
              onChange={() => {
                setStatus(value);
              }}
            />
            {value === 'active' ? t('extension.targetLibrary') : t('extension.targetCatalog')}
          </label>
        ))}
      </fieldset>
      {deps.pageHtml ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={keepAsSeen}
            onChange={(event) => {
              setKeepAsSeen(event.target.checked);
            }}
          />
          <span>
            {t('extension.keepAsSeen')}
            <span className="block text-xs text-muted">{t('extension.keepAsSeenHint')}</span>
          </span>
        </label>
      ) : null}
      {tabs.length > 0 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-group`} className="text-sm font-medium">
            {t('extension.cockpitGroup')}
          </label>
          <select
            id={`${id}-group`}
            value={groupId}
            onChange={(event) => {
              setGroupId(event.target.value);
            }}
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          >
            <option value="">{t('extension.cockpitGroupNone')}</option>
            {tabs.map((tabItem) => (
              <optgroup key={tabItem.id} label={tabItem.name}>
                {tabItem.groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            deps.openUrl(data.connection.serverUrl);
          }}
          className="text-sm text-muted underline hover:text-fg"
        >
          {t('extension.openInHort')}
        </button>
        <button
          type="submit"
          disabled={saving}
          aria-describedby={`${id}-hint`}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:brightness-95 disabled:opacity-60"
        >
          {saving ? t('extension.saving') : existing ? t('extension.update') : t('extension.save')}
        </button>
      </div>
      <p id={`${id}-hint`} className="text-right text-xs text-muted">
        {t('extension.saveHint')}
      </p>
    </form>
  );
}
