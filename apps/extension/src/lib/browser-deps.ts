import { browser } from 'wxt/browser';
import type { NewTabDeps } from '../components/NewTab.js';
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
import { loadConnection, saveConnection } from './settings.js';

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
  openWindow: (urls) => {
    void browser.windows.create({ url: urls, focused: true });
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

/** Wiring of the options page to the real browser APIs. */
export const optionsDeps: OptionsDeps = {
  loadConnection,
  saveConnection,
  requestPermission: (pattern) => browser.permissions.request({ origins: [pattern] }),
  createClient,
  openUrl,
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
