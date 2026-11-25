# Browser extension and bookmarklet

Two ways to save the page you are looking at.

## Bookmarklet (any browser)

1. In Hort, open **Settings → Bookmarklet**.
2. Drag the **Save to Hort** button into your browser's bookmarks bar (or create a bookmark
   and paste the code shown below the button as its address).
3. On any page, click the bookmarklet: a small Hort window opens with address and title filled
   in. Add tags, a note, collections or a cockpit group and save; the window closes itself.

It uses your normal Hort sign-in. Some sites block bookmarklets with a strict Content Security
Policy; use the extension there.

## Extension (Chrome, Edge, Firefox)

Not yet in the browser stores. Build it yourself or download the `browser-extension` artifact
of a CI run:

```
pnpm install
pnpm --filter @hort/extension zip   # apps/extension/.output/hort-extension-*-{chrome,firefox}.zip
```

**Chrome / Edge**: open `chrome://extensions`, enable _Developer mode_, _Load unpacked_ and pick
`apps/extension/.output/chrome-mv3` (after `pnpm --filter @hort/extension build`).

**Firefox**: open `about:debugging#/runtime/this-firefox`, _Load Temporary Add-on…_ and pick
`apps/extension/.output/firefox-mv3/manifest.json` (temporary until Firefox restarts; a
permanent install needs a signed package).

### Connect

1. In Hort: **Settings → API tokens**, create a token with access _Read and write_, copy it.
2. Open the extension's settings (right-click the toolbar icon → _Options_), enter your Hort
   address (e.g. `https://hort.example.org`) and the token, then **Save and test**. The browser
   asks once for permission to talk to that address — nothing else.

### Use

Click the toolbar icon or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>. Title, tags,
note, collections, library or catalog, and optionally a cockpit group. Save with the button or
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd>. Pages you already saved are recognized; saving
then updates the existing bookmark.

### Privacy

The extension talks only to your Hort server. It reads the address and title of the current
tab when you open the popup (`activeTab`), stores the server address and token locally, and
sends no cookies, telemetry or anything to third parties.

### Development

`pnpm --filter @hort/extension dev` (Chrome) or `dev:firefox` starts a browser with the
extension and hot reload. See [ADR 0023](adr/0023-browser-extension-and-bookmarklet.md).
