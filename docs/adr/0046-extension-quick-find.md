# 0046 – Quick find in the extension: address-bar keyword and hotkey

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: "Browser address-bar keyword (omnibox) and global hotkey quick-find in the
extension". The finder should be one keystroke away from any page, in every browser.

## Decision

- **Keyword `hort`** (manifest `omnibox`). While typing after the keyword, a background service
  worker asks the user's server (`GET /bookmarks?q=…&limit=6`, the API token, no cookies) and
  shows the hits as suggestions; only the answer to the latest keystroke is used. A chosen
  suggestion opens the bookmark; Enter on free text opens `/library?q=…` on the server. Only
  http(s) addresses are opened directly – anything else becomes a search. The keyword is
  written out (not `h`) so that ordinary searches starting with a short word never switch into
  Hort mode by accident.
- **Hotkey <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>** (command `quick-find`) opens a small
  extension window with a combobox (ARIA combobox + listbox, arrow keys, Enter, Escape); the
  last option searches the library. A separate window works the same in Chrome and Firefox,
  unlike opening the toolbar popup from code. "Global" (OS-wide) shortcuts are not used: Chrome
  limits them to <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+digit and Firefox does not support them; the
  browser's shortcut settings can change the key.
- **No new permissions or dependencies.** The omnibox needs none; the server access is the
  optional host permission granted when connecting. Suggestion text is XML-escaped for Chrome
  and plain text for Firefox.
- The search covers library and catalog, as in the web app – the catalog is exactly the "rarely
  used links" this is for.

## Consequences

- The server sees the words typed after the keyword or in quick find – nothing else from the
  address bar (documented in docs/extension.md).
- Opening a bookmark from the extension does not count as an "open" yet (there is no API for
  open counts); can be added with usage-based suggestions later.
