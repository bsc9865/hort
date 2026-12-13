# Browser extension and bookmarklet

Two ways to save the page you are looking at.

## Bookmarklet (any browser)

1. In Hort, open **Settings → Bookmarklet**.
2. Drag the **Save to Hort** button into your browser's bookmarks bar (or create a bookmark
   and paste the code from **Show the code** as its address).
3. On any page, click the bookmarklet: a small Hort window opens with address and title filled
   in. Add tags, a note, collections or a cockpit group and save; the window closes itself.

It uses your normal Hort sign-in. Some sites block bookmarklets with a strict Content Security
Policy; use the extension there.

## Extension (Chrome, Edge, Firefox)

There are two variants from the same code; install **one** of them:

- **Hort** – save pages (popup, "save all tabs").
- **Hort – cockpit new tab** – the same, plus your cockpit as the browser's new-tab page. A
  new-tab override cannot be switched off inside an extension, hence a separate variant.

Not yet in the browser stores (the listing is prepared in [store-listing.md](store-listing.md)).
Download the ZIP files of a [release](https://github.com/bsc9865/hort/releases/latest), or build
them yourself:

```
pnpm install
pnpm --filter @hort/extension zip
# apps/extension/.output/hort-extension-*-{chrome,firefox}.zip
# apps/extension/.output/newtab/hort-extension-newtab-*-{chrome,firefox}.zip
```

For an unpacked install use `apps/extension/.output/chrome-mv3` (plain) or
`apps/extension/.output/newtab/chrome-mv3` (new tab) after `pnpm --filter @hort/extension build`.

**Chrome / Edge**: open `chrome://extensions`, enable _Developer mode_, _Load unpacked_ and pick
`apps/extension/.output/chrome-mv3` (after `pnpm --filter @hort/extension build`).

**Firefox**: open `about:debugging#/runtime/this-firefox`, _Load Temporary Add-on…_ and pick
`apps/extension/.output/firefox-mv3/manifest.json` (temporary until Firefox restarts; a
permanent install needs a signed package).

### Safari (Mac)

Safari extensions live inside a Mac app, so the **Hort desktop app for macOS brings it along**
(ADR 0099; the plain variant, not the new-tab one). Install the desktop app, open it once, then
switch on **Hort** in Safari → _Settings → Extensions_ and allow it on your Hort address when
Safari asks. It needs Safari 16.4 or newer. Safari has no address-bar keyword and no bookmarks
API, so `hort` + space and the bookmark sync are missing there; everything else works as in the
other browsers.

Building it yourself: `pnpm --filter @hort/desktop run safari-extension` creates
`apps/desktop/safari/build/HortSafari.appex` (the Safari build of the extension plus a small
native part); `tauri build` on a Mac runs it and puts it into `Hort.app/Contents/PlugIns`. A
locally built app is only signed ad hoc: enable Safari's _Settings → Advanced → Show features for
web developers_, then _Developer → Allow unsigned extensions_.

### Connect

1. Open the extension's settings (right-click the toolbar icon → _Options_), enter your Hort
   address (e.g. `https://hort.example.org`) and click **Connect with Hort**. The browser asks
   once for permission to talk to that host (on any port, since Safari does not accept ports in
   permissions) — nothing else.
2. Hort opens in a new tab and asks whether to connect the browser extension (sign in first if
   needed). Click **Connect**: the tab closes and the extension has its own API token, named
   _Browser extension (Chrome)_ or similar, which you can revoke under **Settings → API tokens**
   (ADR 0102).

Alternatively create a token with access _Read and write_ under **Settings → API tokens**, paste it
under **Or connect with an API token** and click **Save and test**.

### Use

Click the toolbar icon or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>. For pages behind a
login or paywall, tick **Archive the page as I see it**: the extension sends the page as your
browser shows it, and the archive copy is made from that instead of the server fetching the
address (which would only get the login page). Title, tags,
note, collections, library or catalog, and optionally a cockpit group. Save with the button or
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd>. Pages you already saved are recognized; saving
then updates the existing bookmark.

### Find from the address bar and with a hotkey

- **Address bar:** type `hort`, then a space or <kbd>Tab</kbd>, then words – matching
  bookmarks from your library and catalog appear as suggestions (same search syntax as the web
  app: `tag:`, `site:`, `is:` …). Choose one to open it; <kbd>Enter</kbd> on your own words
  opens the search in the library.
- **Quick find:** <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> opens a small search window.
  Type, choose with <kbd>↑</kbd>/<kbd>↓</kbd>, <kbd>Enter</kbd> opens the bookmark in a new tab,
  <kbd>Esc</kbd> closes. The last entry searches the library.

Both shortcuts can be changed in the browser (Chrome/Edge: `chrome://extensions/shortcuts`,
Firefox: Add-ons → ⚙ → Manage extension shortcuts). A read-only token is enough for finding.

### Save all tabs

**Save all tabs of this window** in the popup lists the window's web pages (each address once,
up to 100). Pages you already saved are marked and unticked. Choose tags and a collection –
by default a new one named "Tabs of <date>" – and save them in one go. The first time, the
browser asks for access to your tabs (needed to read their addresses); in Firefox the popup may
close while asking, just open it again.

### Restore a session

**Open a collection as tabs** opens the web links of a collection (at most 100, newest first) in a
new browser window – so "Save all tabs" and this button together save and restore tab sessions.
Opening tabs needs no extra permission.

### Highlight on the page

**Highlight on this page** in the popup lets you select text on the page you are reading and save
it with the floating "Highlight in Hort" button – the page is saved too if it was not yet. Your
highlights of the page are marked when you start; they also show in Hort's reader view.

### Sync with browser bookmarks

In the extension's **options**, "Sync with browser bookmarks" connects one Hort collection with a
browser folder "Hort: <collection>" (created for you; the browser asks for access to your
bookmarks once). New bookmarks go to the other side; one deleted in the browser leaves the
collection but stays in Hort; one removed from the collection in Hort disappears from the folder.
It runs every 15 minutes and shortly after changes; "Sync now" runs it at once. Sub-folders are
not synced. For your whole bookmark tree, use [Floccus](floccus.md).

### Cockpit as new tab (new-tab variant)

Every new tab shows your cockpit: tabs, groups and links (read only), with the quick filter
(<kbd>F</kbd>, <kbd>Enter</kbd> opens the first match). Links open in the same tab. The last
cockpit is kept locally, so the page appears instantly and also works offline; fresh data loads
in the background. **Edit in Hort** opens the web app. A read-only token is enough for this page.

### Privacy

The extension talks only to your Hort server. It reads the address and title of the current
tab when you open the popup (`activeTab`), sends what you type after the `hort` keyword or in
quick find to your server as a search (nothing else from the address bar reaches it), the addresses of all tabs of a window only for
"save all tabs" (optional `tabs` permission, asked on first use), stores the server address,
token and – in the new-tab variant – the last cockpit and favicons locally, and sends no
cookies, telemetry or anything to third parties.

### Development

`pnpm --filter @hort/extension dev` (Chrome) or `dev:firefox` starts a browser with the
extension and hot reload (`HORT_NEWTAB=1` for the new-tab variant). See
[ADR 0023](adr/0023-browser-extension-and-bookmarklet.md) and [ADR 0031](adr/0031-save-all-tabs-and-new-tab-page.md).
