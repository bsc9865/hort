import { browser } from 'wxt/browser';
import type { NewTabDeps } from '../components/NewTab.js';
import type { BookmarkSyncDeps } from '../components/BrowserSync.js';
import type { OptionsDeps } from '../components/Options.js';
import type { PopupDeps } from '../components/Popup.js';
import type { QuickFindDeps } from '../components/QuickFind.js';
import { HortClient } from './client.js';
import {
  loadCockpitCache,
  loadFavicons,
  loadSelectedTab,
  saveCockpitCache,
  saveFavicons,
  saveSelectedTab,
} from './cockpit-cache.js';
import { webChildren, type BookmarksApi } from './bookmark-sync.js';
import { challengeFor, connectUrl, randomToken } from './pairing.js';
import {
  CONNECTION_KEY,
  loadConnection,
  loadPairing,
  loadSyncConfig,
  PAIRING_KEY,
  saveConnection,
  savePairing,
  saveSyncConfig,
} from './settings.js';
import { IS_SAFARI } from './target.js';

const createClient = (connection: Parameters<PopupDeps['createClient']>[0]) =>
  new HortClient(connection);

const openUrl = (url: string) => {
  void browser.tabs.create({ url });
};

/** Wiring of the popup to the real browser APIs. */
export const popupDeps: PopupDeps = {
  loadConnection,
  currentTab: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab?.url ? { url: tab.url, title: tab.title ?? '' } : null;
  },
  createClient,
  openOptions: () => {
    void browser.runtime.openOptionsPage();
  },
  openUrl,
  close: () => {
    window.close();
  },
  windowTabs: async () => {
    const tabs = await browser.tabs.query({ currentWindow: true });
    return tabs.flatMap((tab) => (tab.url ? [{ url: tab.url, title: tab.title ?? '' }] : []));
  },
  requestTabsPermission: () => browser.permissions.request({ permissions: ['tabs'] }),
  highlightPage: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return;
    await browser.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['/highlighter.js'],
    });
  },
  openWindow: (urls) => {
    void browser.windows.create({ url: urls, focused: true });
  },
  pageHtml: async () => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return null;
    const [result] = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => `<!doctype html>${document.documentElement.outerHTML}`,
    });
    return typeof result?.result === 'string' ? result.result : null;
  },
};

/** Wiring of the quick-find window (ADR 0046). */
export const quickFindDeps: QuickFindDeps = {
  loadConnection,
  createClient,
  openUrl,
  openOptions: () => {
    void browser.runtime.openOptionsPage();
  },
  close: () => {
    window.close();
  },
};

/** The browser's bookmarks for the sync (ADR 0070); needs the optional "bookmarks" permission. */
export const browserBookmarks: BookmarksApi = {
  children: async (folderId) => webChildren(await browser.bookmarks.getChildren(folderId)),
  create: async (folderId, item) => {
    await browser.bookmarks.create({ parentId: folderId, url: item.url, title: item.title });
  },
  remove: async (id) => {
    await browser.bookmarks.remove(id);
  },
};

/** The browser sync (ADR 0070), on the browser's own bookmarks. */
const bookmarkSync: BookmarkSyncDeps = {
  load: loadSyncConfig,
  save: saveSyncConfig,
  requestPermission: () => browser.permissions.request({ permissions: ['bookmarks'] }),
  createFolder: async (title) => {
    // "Other bookmarks" (Chrome) or the bookmarks menu's sibling (Firefox).
    const [root] = await browser.bookmarks.getTree();
    const parent = root?.children?.[1] ?? root?.children?.[0];
    const folder = await browser.bookmarks.create({
      ...(parent ? { parentId: parent.id } : {}),
      title,
    });
    return folder.id;
  },
  api: browserBookmarks,
};

/** Wiring of the options page to the real browser APIs. */
const BROWSER_NAMES: Record<string, string> = {
  chrome: 'Chrome',
  firefox: 'Firefox',
  edge: 'Edge',
  safari: 'Safari',
  opera: 'Opera',
};
const buildBrowser = (import.meta.env as Record<string, string | undefined>).BROWSER ?? '';

export const optionsDeps: OptionsDeps = {
  loadConnection,
  saveConnection,
  requestPermission: (pattern) => browser.permissions.request({ origins: [pattern] }),
  createClient,
  openUrl,
  startPairing: async (serverUrl, name) => {
    const verifier = randomToken();
    const state = randomToken();
    await savePairing({ serverUrl, verifier, state, createdAt: Date.now() });
    const challenge = await challengeFor(verifier);
    await browser.tabs.create({ url: connectUrl(serverUrl, { challenge, state, name }) });
  },
  loadPairing,
  watchPairing: (onChange) => {
    const listener = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && (CONNECTION_KEY in changes || PAIRING_KEY in changes)) onChange();
    };
    browser.storage.onChanged.addListener(listener);
    return () => {
      browser.storage.onChanged.removeListener(listener);
    };
  },
  browserName: BROWSER_NAMES[buildBrowser] ?? 'Browser',
  // Safari has no bookmarks API (ADR 0099): no browser sync there.
  ...(IS_SAFARI ? {} : { bookmarkSync }),
};

/** Wiring of the new-tab page (only in the "Hort with cockpit new tab" variant). */
export const newTabDeps: NewTabDeps = {
  loadConnection,
  createClient,
  loadCache: loadCockpitCache,
  saveCache: saveCockpitCache,
  loadFavicons,
  saveFavicons,
  loadSelectedTab,
  saveSelectedTab,
  openOptions: () => {
    void browser.runtime.openOptionsPage();
  },
};
