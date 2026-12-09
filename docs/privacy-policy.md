# Privacy policy – Hort browser extension and apps

Applies to the Hort browser extensions ("Hort" and "Hort – cockpit new tab"), the Hort desktop
app and the Hort iPhone app. Last updated: 2026-12-08.

## Short version

Hort is self-hosted. The extension and the apps talk **only to the Hort server whose address you
enter** – your own, or one run by someone you trust. Nothing is sent to the developers of Hort
or to any third party. There is no analytics, no tracking and no advertising.

## What the extension handles

- **The page you save:** when you click the Hort icon (or press the shortcut), the extension
  reads the address and title of the current tab and sends them, with the tags, note and
  collections you enter, to your Hort server.
- **All tabs of a window**, only when you use "Save all tabs" (the browser asks for the "tabs"
  permission the first time).
- **Your browser bookmarks**, only when you switch on the bookmark sync in the options (the
  browser asks for the "bookmarks" permission); one folder is kept the same as one collection.
- **Text you highlight** on a page, only when you start "Highlight on this page".
- **The whole page as your browser shows it**, only when you tick "Archive the page as I see it"
  while saving (for pages behind a login); it goes to your Hort server to become the archive
  copy and may contain what that page shows you personally.
- **Searches** you type after `hort` in the address bar or in quick find go to your server to
  find matching bookmarks.

## What is stored on your device

The address of your Hort server, the API token you created there, your settings and a small
cache (e.g. site icons for the new-tab page) are kept in the browser's extension storage. The
desktop and iPhone apps keep the session and a copy of the data they loaded on the device, per
server. Removing the extension or the app deletes this.

## What is sent where

Only to your Hort server, over the address you entered (HTTPS when your server uses it). The
browser asks for permission to contact exactly that address. Your Hort server's administrator
is responsible for the data stored there; see your server's own terms.

## Not done

No data is sold or transferred to third parties, used for advertising, used to determine
creditworthiness or used for any purpose other than the features above.

## Contact

Questions: open an issue at https://github.com/bsc9865/hort/issues.
