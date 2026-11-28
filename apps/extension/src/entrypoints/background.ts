import { DEFAULT_LOCALE, resolveLocale, resources } from '@hort/i18n';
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
import { loadConnection } from '../lib/settings.js';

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

  browser.omnibox.onInputStarted.addListener(() => {
    void browser.omnibox.setDefaultSuggestion({ description: i18n.t('extension.omnibox.default') });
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
