import { browser } from 'wxt/browser';
import type { OptionsDeps } from '../components/Options.js';
import type { PopupDeps } from '../components/Popup.js';
import { HortClient } from './client.js';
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
};

/** Wiring of the options page to the real browser APIs. */
export const optionsDeps: OptionsDeps = {
  loadConnection,
  saveConnection,
  requestPermission: (pattern) => browser.permissions.request({ origins: [pattern] }),
  createClient,
  openUrl,
};
