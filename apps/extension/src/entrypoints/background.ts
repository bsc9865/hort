import { DEFAULT_LOCALE, resolveLocale, resources } from '@hort/i18n';
import { EXTENSION_DONE_PATH } from '@hort/shared';
import i18next from 'i18next';
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { HortClient } from '../lib/client.js';
import {
  enteredTarget,
  OMNIBOX_SUGGESTIONS,
  QUICK_FIND_COMMAND,
  toSuggestions,
} from '../lib/quick-find.js';
import { runSync } from '../lib/bookmark-sync.js';
import { highlightMessageSchema, type HighlightReply } from '../lib/page-highlight.js';
import { browserBookmarks } from '../lib/browser-deps.js';
import { exchangeCode, PairingError, pairingCode } from '../lib/pairing.js';
import {
  loadConnection,
  loadPairing,
  loadSyncConfig,
  saveConnection,
  savePairing,
  saveSyncConfig,
} from '../lib/settings.js';
import { IS_SAFARI } from '../lib/target.js';

/**
 * Address-bar keyword "hort" and the quick-find hotkey (ADR 0046). The worker only talks to the
 * user's own server, with the stored token, and only while the user types after the keyword.
 */
export default defineBackground(() => {
  const i18n = i18next.createInstance();
  void i18n.init({
    resources,
    lng: resolveLocale(navigator.languages.join(',')),
    fallbackLng: DEFAULT_LOCALE,
    interpolation: { escapeValue: false },
  });
  // Firefox shows descriptions as plain text; Chrome parses XML markup.
  const markup = !navigator.userAgent.includes('Firefox');
  let latest = 0;

  // Safari has no address-bar keyword (ADR 0099).
  if (!IS_SAFARI) {
    browser.omnibox.onInputStarted.addListener(() => {
      void browser.omnibox.setDefaultSuggestion({
        description: i18n.t('extension.omnibox.default'),
      });
    });

    browser.omnibox.onInputChanged.addListener((text, suggest) => {
      const request = ++latest;
      const query = text.trim();
      if (query === '') {
        suggest([]);
        return;
      }
      void (async () => {
        const connection = await loadConnection();
        if (!connection) {
          void browser.omnibox.setDefaultSuggestion({
            description: i18n.t('extension.omnibox.notConnected'),
          });
          return;
        }
        try {
          const hits = await new HortClient(connection).search(query, OMNIBOX_SUGGESTIONS);
          // Only the answer to the latest keystroke counts.
          if (request === latest) suggest(toSuggestions(hits, markup));
        } catch {
          if (request === latest) {
            void browser.omnibox.setDefaultSuggestion({
              description: i18n.t('extension.omnibox.unreachable'),
            });
          }
        }
      })();
    });

    browser.omnibox.onInputEntered.addListener((text, disposition) => {
      void (async () => {
        const connection = await loadConnection();
        if (!connection) {
          await browser.runtime.openOptionsPage();
          return;
        }
        const url = enteredTarget(text, connection.serverUrl);
        if (disposition === 'currentTab') await browser.tabs.update({ url });
        else await browser.tabs.create({ url, active: disposition === 'newForegroundTab' });
      })();
    });
  }

  // Browser bookmarks sync (ADR 0070): every 15 minutes and shortly after changes.
  const SYNC_ALARM = 'hort-bookmark-sync';
  let syncing = false;
  let quietUntil = 0;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const syncBookmarks = async () => {
    if (syncing) return;
    const [config, connection] = await Promise.all([loadSyncConfig(), loadConnection()]);
    if (!config || !connection) return;
    if (!(await browser.permissions.contains({ permissions: ['bookmarks'] }))) return;
    syncing = true;
    try {
      const next = await runSync(new HortClient(connection), browserBookmarks, config);
      await saveSyncConfig(next);
    } catch (error) {
      // Offline or the server is down: the next round tries again.
      console.warn('Bookmark sync failed', error);
    } finally {
      syncing = false;
      // Our own changes fire bookmark events too; they must not start another round.
      quietUntil = Date.now() + 5000;
    }
  };
  // Safari has no bookmarks API: no sync rounds there (ADR 0099).
  if (!IS_SAFARI) void browser.alarms.create(SYNC_ALARM, { periodInMinutes: 15 });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === SYNC_ALARM) void syncBookmarks();
  });
  const soon = () => {
    if (syncing || Date.now() < quietUntil) return;
    clearTimeout(pending);
    pending = setTimeout(() => void syncBookmarks(), 10_000);
  };
  // Only present once the optional permission was granted (the types always declare it).
  const bookmarksApi = (browser as { bookmarks?: typeof browser.bookmarks }).bookmarks;
  if (bookmarksApi) {
    bookmarksApi.onCreated.addListener(soon);
    bookmarksApi.onRemoved.addListener(soon);
    bookmarksApi.onChanged.addListener(soon);
    bookmarksApi.onMoved.addListener(soon);
  }

  // Highlights made on the live page (ADR 0071): the injected script asks the worker, which
  // holds the connection. Unsaved pages are saved first.
  // eslint-disable-next-line @typescript-eslint/no-misused-promises -- a returned promise is the reply.
  browser.runtime.onMessage.addListener((raw: unknown, sender) => {
    const parsed = highlightMessageSchema.safeParse(raw);
    if (!parsed.success || !sender.tab) return undefined;
    const message = parsed.data;
    return (async (): Promise<HighlightReply> => {
      const connection = await loadConnection();
      if (!connection) return { ok: false, error: 'Not connected' };
      const client = new HortClient(connection);
      try {
        let bookmark = await client.lookup(message.url);
        if (message.type === 'hort-highlights') {
          return { ok: true, texts: bookmark ? await client.highlightTexts(bookmark.id) : [] };
        }
        bookmark ??= await client.createBookmark({
          url: message.url,
          title: message.title,
          source: 'extension',
        });
        await client.addHighlight(bookmark.id, message);
        return { ok: true, texts: [message.text] };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    })();
  });

  // "Connect with Hort" (ADR 0102): the confirmation ends on the server's "connected" page;
  // its address carries the one-time code. Only addresses of the server's host are visible.
  const redeeming = new Set<string>();
  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    const url = changeInfo.url;
    if (!url?.includes(EXTENSION_DONE_PATH)) return;
    void (async () => {
      const pairing = await loadPairing();
      const code = pairingCode(url, pairing);
      if (!pairing || !code || redeeming.has(code)) return;
      redeeming.add(code);
      try {
        await saveConnection(await exchangeCode(pairing, code));
        await savePairing(null);
      } catch (error) {
        // Shown on the options page, which offers to start again.
        await savePairing({
          ...pairing,
          error: error instanceof PairingError ? error.code : 'INTERNAL',
        });
        return;
      }
      // The page says it can be closed, should the browser refuse.
      browser.tabs.remove(tabId).catch((error: unknown) => {
        console.warn('Could not close the Hort tab', error);
      });
    })();
  });

  browser.commands.onCommand.addListener((command) => {
    if (command !== QUICK_FIND_COMMAND) return;
    void browser.windows.create({
      // Relative to the extension's root in Chrome and Firefox.
      url: '/quickfind.html',
      type: 'popup',
      width: 640,
      height: 520,
    });
  });
});
