# Store listing – browser extension

Everything needed to publish the extension in the Chrome Web Store, on addons.mozilla.org (AMO)
and in Microsoft Edge Add-ons. Publishing is done by the maintainer with their own accounts
(see [releasing.md](releasing.md)). Start with the plain variant **Hort**; the variant
**Hort – cockpit new tab** can follow with the same texts plus one sentence about the new-tab
page.

## Files

From the GitHub release of the version:

| Store  | Package                                | Also needed                                                  |
| ------ | -------------------------------------- | ------------------------------------------------------------ |
| Chrome | `hort-extension-<version>-chrome.zip`  | –                                                            |
| Edge   | `hort-extension-<version>-chrome.zip`  | –                                                            |
| AMO    | `hort-extension-<version>-firefox.zip` | `hort-extension-<version>-sources.zip` (the code is bundled) |

Build instructions for the AMO reviewer (paste into "Notes to reviewer"):

```
Node.js 24 and pnpm 12 (corepack enable). In the unpacked sources:
pnpm install
cd apps/extension && pnpm exec wxt zip -b firefox
The package is apps/extension/.output/hort-extension-<version>-firefox.zip.
```

Screenshots (1280 × 800, English interface with sample data) are in [store/](store/):
`1-save.png`, `2-cockpit.png`, `3-library.png`, `4-quick-find.png`. The icon is
`apps/extension/public/icon/128.png`.

## Texts

**Name:** Hort · **Category:** Productivity (Chrome: Workflow & Planning; AMO: Bookmarks)

**Short description** (Chrome at most 132 characters, AMO summary at most 250):

- EN: Save pages to your own Hort server with one click – the free, self-hosted bookmark
  manager. Your data stays with you.
- DE: Speichere Seiten mit einem Klick auf deinem eigenen Hort-Server – der freie, selbst
  gehostete Lesezeichen-Manager. Deine Daten bleiben bei dir.

**Description (EN):**

```
Hort is a free, open-source bookmark manager you host yourself. This extension connects your
browser to your Hort server.

• Save the current page with one click or Alt+Shift+S – with tags, a note, collections and
  optionally straight into your cockpit.
• See at once whether a page is already saved, and edit it instead.
• Save all tabs of a window, and open a saved session again.
• Find bookmarks from the address bar: type "hort", a space and a few words.
• Quick find with Alt+Shift+F.
• Highlight text on a page and keep it in Hort.
• Optional: keep one browser bookmark folder in sync with a collection.

Requires a Hort server (one "docker compose up"): https://github.com/bsc9865/hort
The extension talks only to the server address you enter – no tracking, no analytics, nothing
sent to the developers.
```

**Description (DE):**

```
Hort ist ein freier, quelloffener Lesezeichen-Manager, den du selbst betreibst. Diese
Erweiterung verbindet deinen Browser mit deinem Hort-Server.

• Die aktuelle Seite mit einem Klick oder Alt+Umschalt+S speichern – mit Tags, Notiz,
  Sammlungen und auf Wunsch direkt ins Cockpit.
• Sofort sehen, ob eine Seite schon gespeichert ist, und sie stattdessen bearbeiten.
• Alle Tabs eines Fensters speichern und eine gespeicherte Sitzung wieder öffnen.
• Lesezeichen aus der Adressleiste finden: „hort“, Leertaste und ein paar Wörter tippen.
• Schnellsuche mit Alt+Umschalt+F.
• Text auf einer Seite markieren und in Hort aufheben.
• Optional: einen Lesezeichen-Ordner des Browsers mit einer Sammlung abgleichen.

Braucht einen Hort-Server (ein „docker compose up“): https://github.com/bsc9865/hort
Die Erweiterung spricht nur mit der Server-Adresse, die du eingibst – kein Tracking, keine
Analyse, nichts geht an die Entwickler.
```

**Homepage:** https://github.com/bsc9865/hort ·
**Support:** https://github.com/bsc9865/hort/issues ·
**Privacy policy:** https://github.com/bsc9865/hort/blob/main/docs/privacy-policy.md

## Chrome Web Store: privacy tab

**Single purpose:** Save pages to, and find bookmarks in, the user's own self-hosted Hort
bookmark manager.

**Permission justifications:**

| Permission                             | Justification                                                                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                            | Reads the address and title of the current tab when the user opens the popup to save it, and lets the highlighter run on that tab after a click.                                      |
| `storage`                              | Keeps the server address, the API token and the settings on the device.                                                                                                               |
| `alarms`                               | Runs the optional bookmark sync every 15 minutes.                                                                                                                                     |
| `scripting`                            | Injects the highlighter into the current tab, only when the user clicks "Highlight on this page".                                                                                     |
| `tabs` (optional)                      | Reads the addresses of all tabs of a window for "Save all tabs"; requested on first use.                                                                                              |
| `bookmarks` (optional)                 | Keeps one browser bookmark folder in sync with a collection; requested when the user turns the sync on.                                                                               |
| Host permissions (optional, `http(s)`) | Hort is self-hosted on any domain, so the address cannot be listed in advance. The extension requests access to exactly the server address the user enters, at runtime, and no other. |

**Remote code:** No – all code is in the package.

**Data usage** – tick these, each for "app functionality" only:

- **Web history** (the address of a page the user saves or a tab they save)
- **Website content** (page title, text the user highlights)
- **Authentication information** (the API token the user enters, stored on the device and sent
  only to their own server)

and certify: not sold to third parties, not used or transferred for purposes unrelated to the
single purpose, not used to determine creditworthiness.

## AMO

- **Data collection:** the manifest already declares `data_collection_permissions: none` –
  nothing is sent to the developers. If the form asks, explain that data goes only to the
  user's own server.
- Choose "On this site" (listed) distribution. The add-on id is fixed in the manifest
  (`extension@hort.invalid`, new-tab variant `newtab@hort.invalid`); keep it, or existing
  installations would not update.

## Edge Add-ons

The Chrome package and the Chrome texts work unchanged; Edge asks the same privacy questions in
shorter form.

## Costs and review

- Chrome Web Store: a one-time developer registration fee charged by Google; review usually takes
  a few days. Optional host permissions can lead to a closer look – the justification above
  explains why.
- AMO and Edge Add-ons: free; AMO reviews bundled code against the sources package.
