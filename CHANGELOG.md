# Changelog

All notable changes to Hort. The format follows [Keep a Changelog](https://keepachangelog.com/),
versions follow [Semantic Versioning](https://semver.org/): a new major version is needed for
changes that break the REST API, the JSON export format or an upgrade without manual steps.

## [Unreleased]

## [1.16.4] – 2026-12-27

### Changed

- **Users page:** with e-mail set up, the introduction no longer says that Hort sends no email;
  it points to “Forgot your password?” instead.
- **After restoring a Hort backup**, **Build your cockpit from them** is no longer offered: the
  backup brought its cockpit along, and the cockpit shows it without reloading the page.
- **One number per collection:** the collection picker and the command palette count a
  collection with its sub-collections, as the sidebar does (it said "YouTube-Abos 0" there).
- **Search hint for familiar command names:** `collection:"YouTube-Abos"` found nothing, because
  the command is `in:`. A line above the results now says so and offers the right one.
- **"Last active" in the user list** stays current: it is updated every five minutes while
  someone uses Hort, not only when their session is extended.
- **Tag suggestions:** the tag field suggests up to 20 tags instead of 8, and says when more match
  (type on to narrow them down).
- **Choosing a collection by typing, everywhere:** moving several bookmarks (**Collection…**),
  **Inside** for a new collection, **Into the collection** for feeds, rule actions and merging
  collections now use a field that finds a collection by part of its path, like the edit dialog,
  instead of a long list without search.
- **A grip to drag bookmarks:** list and compact rows have a grip (⋮⋮) at the start to drag
  them onto a collection; grabbing the row elsewhere selected text instead.
- **Select all in a view:** after **Select all**, which takes the loaded bookmarks, a second
  button selects everything in the view (**Select all 400 in this view**, up to 1000), without
  clicking **Load more** again and again.

## [1.16.3] – 2026-12-27

### Added

- **Import of CSV tables:** any CSV file with a `url` column can be imported, Hort's own CSV
  export too (title, description, note, tags, collections, read state, favorite and date come
  along). Before, only the CSV files of Raindrop.io, Pocket and Instapaper were recognized.

### Fixed

- **Collections missing in the edit dialog:** the collection field offered only the first 50
  collections, so with many of them (after a big import, say) later ones could only be found by
  typing. It now lists them all.
- **Tag filter showed only 500 tags:** in the library's filters, the rarest tags were missing
  without a hint once you had more than 500. All tags are offered now.
- **Backup not restorable after "Create cockpit from collections":** collection names may have 200
  characters, cockpit names only had 100. Such a cockpit's groups could not be saved ("Please
  check your input") and its JSON export was rejected on import. Cockpit names now take 200
  characters too, so such backups restore again.
- **"Please check your input" without saying what:** the e-mail, saving by e-mail, AI, backup
  and cockpit forms now list the fields that are missing or wrong, e.g. "SMTP server: missing".
- **One message for every failed import:** a damaged JSON file, an unknown JSON or CSV export, a
  Hort export from a newer version, a broken ZIP archive and a file without bookmarks now each get
  their own message, instead of "This file is not a bookmarks export" for all of them.
- **Importing a backup twice doubled the cockpit:** with "Skip addresses that are already saved",
  cockpit tabs that are already there unchanged are no longer added again.
- **Sideways scrolling on phones:** a long bookmark title, and long tag or collection names
  without spaces (on **Tags** and **Tidy up**), made the page wider than the screen.
- **Missing site icons and previews for large pages:** pages over 2 MB (many YouTube channels,
  for one) got no favicon or preview image, and each was downloaded three times in vain. Hort now
  reads the start of such pages, where these details are. Bookmarks whose details failed to load
  get another try after the update.
- **AI: Test connection** now tests what the form shows, also before saving, and says in your
  language when no address is entered yet.
- **Personal backup:** a failed backup now says why in your language (server not reachable, user
  name or password refused, …) instead of a technical message such as "connect ECONNREFUSED".
- **Clearer messages when sharing and confirming your password:** sharing a collection with an
  email address that has no account said "This item could not be found"; now it says so, as it
  does for your own address and for people who have access already. A wrong password when
  switching two-factor sign-in on or off no longer speaks of "email or password".
- **"Hort can’t reach the server" carries on by itself:** the page asks the server again every
  few seconds, and right when the device is back online, as its text promises.
- **No twin highlights:** highlighting a passage that is highlighted already gives it the new
  color instead of adding a second, identical highlight.
- **Invite links:** a number of days outside 1–30 is explained under the field instead of being
  changed silently.
- **Import of an empty file** says that the file is empty, instead of asking you to choose one.

## [1.16.2] – 2026-12-27

### Fixed

- **Downloads in the Mac app did nothing:** export (JSON, HTML, CSV, Markdown, Obsidian),
  backups and e-books failed without a message. The app now saves them in the Downloads folder
  itself; a message names the file and offers **Show in Finder** (**Show in folder** on Windows
  and Linux).
- **Imports in the Mac app failed** with "Please check your input": the file got lost on its way
  to the server. File uploads were affected the same way.

## [1.16.1] – 2026-12-20

### Fixed

- **"…" menu cut off in the cards and moodboard layouts**: the menu was clipped by the card. It
  now floats above the page and stays inside the window, moving sideways or opening upwards when
  there is no room.
- **Popups leaving a small window:** the Tools menu, the collection and tag suggestions in the
  edit dialog, the cockpit's **All tabs** list and the account menu stay inside the window (they
  scroll when neither side has room); the reader's **Display** panel no longer leaves a phone
  screen on the left.

## [1.16.0] – 2026-12-20

### Added

- **Delete by dragging** (#7): while a bookmark or a selection is dragged from the list, a
  **Drop here: move to the trash** zone appears at the bottom of the window, in every layout;
  **Undo** brings them back.
- **Sorting** in the library, catalog, trash and every collection (#6): newest or oldest first,
  title A–Z, website A–Z, most opened or last opened. `GET /bookmarks` takes `sort`.
- **Views remembered in your account:** each collection keeps its own layout and order on every
  device; **Apply to all collections** makes one collection's view the general one (#6). New user
  settings `libraryView` and `collectionViews`; layouts kept in a browser before are taken over.

### Fixed

- **English right-click menu in the Mac app** (#7): the menu WebKit shows (Back, Reload …) now
  follows the system language, German included.

## [1.15.2] – 2026-12-19

### Fixed

- **Pages stopped scrolling after following a link out of the help panel** (#5): when the page
  changed before the panel had closed, its scroll lock stayed until the app was reloaded. A
  dialog that disappears while open now closes and releases the lock.

## [1.15.1] – 2026-12-19

### Added

- **Collection symbols by name:** **Search symbols** finds any of about 1,900 emoji by its English
  or German name ("dog" or "Hund" finds 🐕 🐶 🦮 🐩); without a search, the suggestions and a
  **Category** list show them all. Flags (🇮🇹) and keycaps (1️⃣) now count as symbols too.

## [1.15.0] – 2026-12-19

### Added

- **Help in the app:** the user guide – and for administrators the administrator guide – is
  built into Hort, with contents, chapters and search, in your language, offline and in the
  desktop and iPhone app. Open it with **Help** in the account menu or in Settings, with <kbd>?</kbd>
  or from the command palette.
- **? buttons** next to page titles and settings open the matching part of the guide in a side
  panel, so you stay where you are.
- **A quick tour** for new accounts: six steps on the real interface with small animations for
  drag and drop and sorting; accounts already in use get a one-time note. Start it again from
  **Help**. The user setting `tour` (`pending` / `done`) remembers it per account.

## [1.14.1] – 2026-12-19

### Fixed

- **Links from the desktop and iPhone app started with `hort://localhost`:** invite and
  password reset links, share links, the bookmarklet and the addresses shown for the extension,
  OPDS, Floccus, MCP and the API examples now use the server's address (`PUBLIC_URL` when set).
  `GET /api/health` names it as `origin`.

## [1.14.0] – 2026-12-13

### Added

- OPDS catalog for e-reader apps (KOReader, Thorium, Moon+ Reader …) at `/opds`: newest and
  unread articles, collections, smart lists and search, each article – or a whole collection –
  as an EPUB download. Sign-in is HTTP Basic with a read-only API token as password; **Settings
  → Security & API → API tokens → Read on an e-reader (OPDS)** shows the address and creates the
  token in one click.

### Security

- HTTP Basic sign-in (Floccus at `/dav` and the new `/opds`) refuses further wrong tokens from an
  address after 20 failures within 15 minutes.

## [1.13.0] – 2026-12-13

### Added

- Bulk actions: **Read state…** marks the selected bookmarks unread, reading or read, and
  **To cockpit…** places them in a cockpit group (a new group or tab can be created on the
  spot). Both can be undone like the other bulk actions; the REST API gains the bulk actions
  `setReadState` and `addToGroup`.
- The browser extension connects with one click: enter your Hort's address, click **Connect with
  Hort** and confirm in the Hort tab that opens. The extension gets its own API token (revocable
  under Settings → API tokens); pasting a token still works. New endpoint
  `POST /auth/app-grants/token`; `POST /auth/app-grants` accepts `callback: "extension"`.

## [1.12.1] – 2026-12-12

### Changed

- **Share** for a collection has two tabs, **With people** and **Public link**; sharing with people
  is no longer hidden in the edit dialog, which now keeps name, place, color and icon. Merging
  moved to the collection's **…** menu next to deleting.
- Cockpit groups: **Edit** is a pencil next to the group's name, so narrow groups keep a
  one-line footer.
- Phones: **Save as smart list** and **Select** sit in a **…** menu above the search results, so
  the first result moves up; the address of a result keeps a readable part beside its chips.
- The tags and collections fields have the same visible edge as the other fields; dialogs no
  longer leave an empty strip below their buttons.
- The Wayback setting links to the list of domains that are never archived.
- The **command palette** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>) forgives typos: when no
  bookmark matches, it lists what the front parts of your words find under **Did you mean …?**,
  like the search page.

### Fixed

- A bookmark moved to the trash right after saving loads its title and pictures once it is
  restored, and the trash no longer says they are loading.
- After an import, no notice covers the **Show in the library** button (the result box already says
  how many were imported).

## [1.12.0] – 2026-12-12

### Added

- **Drag bookmarks onto a collection:** drag an entry by its title or picture from the library
  onto a collection on the left to move it there (<kbd>Alt</kbd>/<kbd>⌥</kbd>: add it and keep its
  other collections); while selecting, the whole selection comes along; with **Undo**.

### Changed

- **Import from a browser:** the folders of the bookmarks bar become top-level collections instead
  of all hanging below "Bookmarks bar"; in **Create from collections**, links lying directly in a
  collection beside sub-collections go into a group **More links**.
- **Add link** in the cockpit lists bookmarks whose name starts with what you type first, then
  name and address matches; page text no longer brings up unrelated suggestions.
- Bookmarks on an IP address (NAS, router, Home Assistant) show the first letter of their title
  instead of a digit when they have no icon.

## [1.11.1] – 2026-12-11

### Fixed

- **Safari extension could not connect to a Hort address with a port** (e.g.
  `http://192.168.1.10:3000`) and showed a misleading server error: it now asks for access to the
  host without the port, which every browser understands, and explains it when a browser cannot
  ask at all.

## [1.11.0] – 2026-12-10

### Added

- **Safari extension on the Mac:** the macOS desktop app brings the browser extension for Safari
  along – switch on **Hort** in Safari → Settings → Extensions (no address-bar keyword and no
  bookmark sync there).
- **Move collections by drag and drop** in the library's collection list (before, after or into
  another collection, or onto **All bookmarks** for the top level), on phones after a long press,
  and with <kbd>Alt</kbd> + arrow keys; with **Undo**. API: `PUT /api/collections/{id}/position`.

## [1.10.1] – 2026-12-10

### Changed

- Third usability review: the reader view's bar keeps **Mark as read** and **E-book (EPUB)** in a
  **…** menu (it overflowed on phones); the cockpit's side column takes no room while empty; the
  page copy is called the same everywhere (**Page copy**, **Update the copy**, **Copy saved**); a
  feed subscription also takes a website's own address and finds its feed; e-book chapters carry
  the bookmark's own title; phones show the search's “also found” rows as one scrolling line.
- Adding an address that is already saved offers **Complete the saved bookmark** (or restores it
  from the trash) instead of only a hint.

### Fixed

- A collection's e-book without reader views explains why instead of downloading an error file,
  and a partial one says how many articles it holds.
- Destructive menu items (delete, trash, remove) are red again.
- **Show others** under Random finds shows others again; it says when random finds start.
- Feed subscription errors are translated and shown at the address field.

## [1.10.0] – 2026-12-10

### Added

- **Did you mean …?** – a search without results tries the front part of the words (typos).
- **Send new bookmarks to the Wayback Machine** (opt-in under Dead links): archive.org keeps a
  public copy; addresses in private networks and excluded domains are never sent.
- **E-books (EPUB)** for e-readers: one article from the reader view, or a whole collection
  from its **…** menu. API: `/api/bookmarks/{id}/epub`, `/api/collections/{id}/epub`.
- **Pages behind a login:** the browser extension can send the page as you see it
  (**Archive the page as I see it**); the archive copy, reader view and full text are made from
  it. API: `POST /api/bookmarks/{id}/archive/page`.
- **Subscribe to feeds** (RSS/Atom): new articles become bookmarks about hourly, into a
  collection and with tags of your choice. API: `/api/subscriptions`.

### Changed

- Usability polish (second review): **More options** sits in the dialog's button bar; list
  entries show **Edit** and a **…** menu like cards; the current collection's chip is not repeated
  on every entry; an empty collection says how to fill it and asks a plain question when deleted;
  the backup fields appear once automatic backups are on (**Keep the last backups (number)**);
  sites without an icon show the site's own initial (dict.leo.org → L); moodboard tiles without a
  picture are compact; the cockpit's **Add link** warns when a bookmark is already there;
  **Rediscover** keeps its pick for the day and waits until an account is two weeks old.
- A collection's RSS feed and **Delete collection** moved into a **…** menu next to its other
  actions.
- The language you choose in the settings is saved in your account, so it stays after signing in
  again (and e-mails and exports use it). API: `PUT /api/settings/locale`.
- After an import, an empty cockpit offers **Create from collections** first; the import result
  appears right below the button and is announced.
- The archive action is called **Page copy** (German: Seitenkopie), so it is not mistaken for the
  catalog.

### Fixed

- **Undo** after removing a cockpit link puts it back at its old place, not at the end.
- The collection tree's expand arrow is a proper touch target on phones; **None** in the symbol
  picker no longer overflows its circle; the setup page and the cockpit greeting read better.
- Phones: the library tabs wrap instead of widening the page; the collection panel has the
  expand/collapse/sort menu; the cockpit filter shows no keyboard hint.
- The sidebar's **…** menu was cut off on computers; **New collection** is a **+** there now.
- **Edit** no longer sticks out of narrow cockpit groups; collection counts update after the
  trash; Escape closes the **Empty trash** question.

## [1.9.0] – 2026-12-09

### Added

- **Automatic backup** of your own export to a WebDAV folder (e.g. Nextcloud), daily or weekly,
  under **Settings → Import & export**; administrators can switch it off. API:
  `/api/settings/backup`, `/api/admin/user-backups`.
- **One search for everything:** above the results, **Also found** lists matching collections,
  tags and highlights.
- Uploaded **e-books (EPUB)** are searchable by their text, like PDFs.
- A **Moodboard** layout (German: Pinnwand): preview images in columns of varying height. Each
  collection remembers its own layout.
- **Merge** a collection into another (bookmarks and sub-collections move along), **sort all
  collections by name**, and **expand or collapse all** from the sidebar's **…** menu. The API
  takes `POST /api/collections/{id}/merge` and `POST /api/collections/sort-by-name`.
- Collections can have a **symbol**: one of the suggested emoji or any other, shown in the
  sidebar and above the list. The API takes `icon`.

## [1.8.1] – 2026-12-08

### Changed

- Dialogs are as tall as their content, and their buttons stay in view in long dialogs.
- Cards show **Edit** and a **…** menu instead of a row of buttons.
- An empty cockpit column says how to fill it; **+ Add link** no longer wraps.
- The command palette lists everyday commands first, administration last.
- Buttons are announced with their visible text first (e.g. "Edit tab: Work"), which helps
  voice control.
- The bookmarklet code is folded away; German texts say "Server" instead of "Instanz".
- Plainer wording: the search time moved into a tooltip, the cockpit says "all reachable" after
  the link check, custom CSS is folded under **Advanced**, and the reader button is called
  **Reader view** (German: "Leseansicht", filter "Nur angeheftete").
- Phones: search results start right below the search field (syntax help hidden, the layout
  stays compact), the cockpit's actions are in one **Edit** menu, and a fade shows that the tab
  bar goes on.
- The **Tools** menu says in one line what each tool does.
- After saving, the notice offers **Show** (the library, newest first); the weekly count in the
  cockpit updates at once.
- Moving a cockpit link to another group by dragging can be undone from the notice.
- Without e-mail on the server, **Forgot your password?** on the sign-in page explains that the
  administrator can create a reset link.

### Fixed

- Collection counts in the sidebar update right after moving bookmarks to the trash or
  restoring them.

## [1.8.0] – 2026-12-08

### Added

- A **welcome screen** for new accounts explains cockpit, library and catalog and offers three
  ways to start: bring your browser bookmarks, save a first page, or start empty.
- Every cockpit link has a **…** menu: edit, move to another group, move to the catalog and
  remove from the cockpit (with Undo) – no detour through the group dialog.
- **Add link** in the cockpit finds saved bookmarks by name (**From your library**).
- Desktop and iPhone app: **several servers**, e.g. work and home (#1). Add them under
  **Settings → Apps & devices**, switch from the header, the command palette, the tray menu or
  the sign-in page. Each server keeps its own sign-in, cached data and waiting offline changes;
  links shared on the iPhone while offline go to the server they were shared to.
- **Delete collection** sits next to **Edit collection** and asks what happens to the
  bookmarks: keep them, or move them to the trash with the collection (#2, #3). The API takes
  `DELETE /api/collections/{id}?bookmarks=trash`.
- **Settings → Apps & devices → Browser extension**: where to get the extension and what to
  enter, with this server's address.
- The import explains how to export bookmarks from Chrome, Edge, Firefox and Safari; the other
  services are folded under **Other services**.

### Changed

- Browser extension: checkboxes and radio buttons in Hort's accent color. The store listing
  (texts, permission reasons, privacy answers, screenshots) and a privacy policy are in `docs/`.
- The group dialog says **Delete group…**, so it cannot be mistaken for removing a link.
- The add and edit dialog is half as long: description, note, reminder, page watching and
  library or catalog are under **More options** (remembered; opened for bookmarks that use
  them). Hints for tags and collections speak of tapping on phones.
- Settings categories show their one-line description on computers too; **Notifications** and
  **AI** say when the server has not set them up instead of staying empty (#4), and **AI** is gone
  when the server switched AI off.
- A site's entry page that moves within the site (deepl.com → deepl.com/en) no longer counts
  as a redirect; the trash shows no link check notes.
- Checkboxes and radio buttons use Hort's accent color; site icons stay visible in dark mode.
- German: "Smart List" is now "Intelligente Liste".

### Fixed

- The extension's sources package (for Mozilla's review) now builds on its own: it contains the
  workspace packages and the lockfile it needs.
- iPhone app: tapping a bookmark opens it in Safari again – links meant for a new tab did
  nothing there, only a long press worked.
- Library on phones: long titles are cut off instead of running under the **…** button and
  widening the page.
- The address error in the add dialogs disappears as soon as you type, and a failed save
  brings the field into view.
- "Created 1 tabs" and an "Empty trash" question that stayed open after the trash became
  empty (it now also closes with Escape).

## [1.7.0] – 2026-12-08

### Added

- Search finds words inside words from three letters on: `funk` finds "Amateurfunk".
- **Create from collections** can put everything into one tab with a group per collection –
  the default for simple folders. It is also offered after an import and in the command
  palette; an empty cockpit offers **Import bookmarks**.

### Changed

- The library is compact by default: one line per bookmark, about ten on a laptop screen. The
  frequent actions appear on hover, everything else – including the new **Mark as read** and
  **Pin** – is in a **…** menu. **List** and **Cards** are still there.
- Filters are folded behind a **Filters** button; Duplicates, Tags, Highlights, Rules, Ask,
  Rediscover and Tidy up are in a **Tools** menu instead of nine tabs.
- The command palette puts a bookmark whose name starts with what you type first – Enter opens
  it.

## [1.6.0] – 2026-12-06

### Added

- **Add to cockpit** can create the group – and its tab – right in the dialog.
- A click anywhere on a library entry opens its link in a new tab.

### Changed

- Settings are grouped in categories (on a computer as a list on the left, on a phone as an
  overview first); each category has its own address.
- One logo everywhere – web app, desktop and iPhone apps, browser extension: a petrol tile with
  a white "H" and an amber centre.

### Fixed

- The Mac app asks for access to the local network, so it can reach a Hort server at home (for
  example on a NAS); before, macOS could block it without asking.

## [1.5.0] – 2026-12-05

### Added

- Search modes above the results – **Everything**, **Title & tags**, **Full text** and **By
  meaning** – and a badge on every result that tells how it was found; the result count shows
  how long the search took. The API has `mode`, `matchKinds` and `tookMs`.
- Apps can be signed in through the browser with a callback to `hort-app://` (for the coming
  iPhone app), in addition to the loopback address desktop apps use.

## [1.4.0] – 2026-12-05

### Changed

- New, friendlier look: warm paper background, petrol and amber, rounder shapes, larger touch
  targets and new fonts (Inter, Bricolage Grotesque, Literata – served by Hort itself). The
  cockpit greets you and shows something to rediscover next to your groups; the header has an
  account menu with sign-out. Petrol is the new default accent; amber can still be chosen under
  **Settings → Appearance**. Dark mode follows the same design.

### Fixed

- Without a network the desktop app said that saving needs the connection; it now says that
  changes are kept and sent later.

## [1.3.1] – 2026-12-05

### Fixed

- Notices (offline, server out of reach, waiting changes) now appear near the bottom of the
  window instead of covering the menu, and let clicks through.

## [1.3.0] – 2026-12-05

### Added

- The desktop app keeps working without a connection: bookmarks, tags, collections and the
  cockpit can be changed, the changes show at once and are sent when the server answers again
  (also after a restart). Changes to something deleted meanwhile are listed instead of lost;
  changes made elsewhere appear within a minute.
- Change feed for clients that keep their own copy: `GET /api/sync/changes?since=` lists what
  changed (deletions included), create requests accept an own `id`, and changing requests can be
  repeated safely with an `Idempotency-Key` header (see docs/api.md).

## [1.2.0] – 2026-12-05

### Added

- The desktop app can update itself: on the first start it asks whether it may look for new
  versions (once a day, on GitHub); a found version is installed with **Update and restart**.
  Updates are signed, and the app checks the signature and the signed version number before
  installing. **Settings → Desktop app** has the switch and **Check for updates**. Install
  1.2.0 by hand once (1.1.0 cannot update itself); later versions arrive on their own.

## [1.1.0] – 2026-12-04

### Added

- Desktop app for Windows, macOS and Linux (Tauri): your Hort in its own window, a global
  quick-find hotkey (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd>), tray icon,
  autostart, sign-in through the browser (works with single sign-on) and the last loaded data
  when the server is out of reach. Packages are attached to each release; the macOS app is
  signed with a Developer ID and notarized by Apple, Windows and Linux packages are unsigned
  for now.
- `POST /api/auth/app-grants` and `POST /api/auth/app-grants/exchange` for signing apps in
  through the browser.

### Documentation

- Setting Hort up on a Synology NAS with Container Manager, and HTTPS there with Caddy and a
  free deSEC domain name (administrator guide, English and German).

## [1.0.0] – 2026-12-01

The first release: a self-hosted bookmark manager that combines a cockpit, a library, an
archive and a finder.

### Cockpit

- Tabs → groups → links in 1–6 columns, colors, alphabetical sorting, drag and drop with a
  keyboard alternative, a dynamic tab bar and a quick filter.
- As the browser's new-tab page (extension variant "Hort – cockpit new tab").

### Library

- List and card views; tags (hierarchical, with a tag manager), nested collections, Markdown
  notes, the catalog for rarely used links, smart lists, trash with automatic emptying.
- Notes, images, PDFs and other files (uploads up to 25 MB by default).
- Bulk changes with undo, duplicate finder with merge, rule engine on save and on schedule.
- Reminders, "on this day", rediscovery, usage-based suggestions and a tidy-up assistant.

### Archive and reading

- A copy of every page: single-file HTML, reader view, screenshot, optional PDF; full-text
  search inside it.
- Reader view with typography settings and progress; highlights with colors and notes,
  spaced-repetition review; highlighting directly on live pages (extension).
- Dead link checker with archived copies and Wayback Machine lookup (opt-in); redirect
  detection; page change detection.

### Finder

- One search box: keywords, full text, operators (`tag:`, `site:`, `in:`, `is:`, `type:`,
  `before:`, `after:`, `color:` …) and optional semantic search with "find similar".
- Command palette (Ctrl/Cmd+K), address-bar keyword and quick-find hotkey in the extension.

### Capture

- Browser extension for Chrome, Edge and Firefox: save with tags, note and target, save all
  tabs, open a collection as a window, two-way sync with a browser bookmarks folder.
- Bookmarklet, Android share target, iOS Shortcut, save by e-mail, Floccus sync endpoint.
- Imports: browsers and Bookmark Ninja (Netscape HTML), Raindrop, Pocket, Pinboard, Instapaper,
  Linkwarden, Karakeep, Omnivore, Hort JSON, X/Twitter, Reddit, YouTube, Hacker News.

### Your data

- Exports: Netscape HTML, versioned JSON (complete), CSV, Markdown, Obsidian; RSS feeds.
- Scheduled backups to a folder, WebDAV or S3-compatible storage.

### Sharing and platform

- Several users, shared collections with roles, public links with password and expiry.
- REST API with scoped tokens and OpenAPI reference, webhooks, MCP server for AI assistants.
- Optional AI (off by default, local models via Ollama or any OpenAI-compatible endpoint): tag
  suggestions, summaries, questions to your library, organizing proposals.
- Installable app (PWA) with optional offline reading of pinned and unread articles.
- Single sign-on with OpenID Connect (Entra ID, Keycloak, Authentik and others).
- Outgoing HTTP(S) proxy for networks that only allow web access through a proxy.
- Administrators can turn public links and RSS feeds off for the whole server.
- Two-factor sign-in (TOTP), password reset by e-mail, themes and custom CSS, German and
  English interface.
- One Docker image (amd64 and arm64), SQLite in one data volume.

[Unreleased]: https://github.com/bsc9865/hort/compare/v1.16.4...HEAD
[1.16.4]: https://github.com/bsc9865/hort/compare/v1.16.3...v1.16.4
[1.16.3]: https://github.com/bsc9865/hort/compare/v1.16.2...v1.16.3
[1.16.2]: https://github.com/bsc9865/hort/compare/v1.16.1...v1.16.2
[1.16.1]: https://github.com/bsc9865/hort/compare/v1.16.0...v1.16.1
[1.16.0]: https://github.com/bsc9865/hort/compare/v1.15.2...v1.16.0
[1.15.2]: https://github.com/bsc9865/hort/compare/v1.15.1...v1.15.2
[1.15.1]: https://github.com/bsc9865/hort/compare/v1.15.0...v1.15.1
[1.15.0]: https://github.com/bsc9865/hort/compare/v1.14.1...v1.15.0
[1.14.1]: https://github.com/bsc9865/hort/compare/v1.14.0...v1.14.1
[1.14.0]: https://github.com/bsc9865/hort/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/bsc9865/hort/compare/v1.12.1...v1.13.0
[1.12.1]: https://github.com/bsc9865/hort/compare/v1.12.0...v1.12.1
[1.12.0]: https://github.com/bsc9865/hort/compare/v1.11.1...v1.12.0
[1.11.1]: https://github.com/bsc9865/hort/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/bsc9865/hort/compare/v1.10.1...v1.11.0
[1.10.1]: https://github.com/bsc9865/hort/compare/v1.10.0...v1.10.1
[1.10.0]: https://github.com/bsc9865/hort/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/bsc9865/hort/compare/v1.8.1...v1.9.0
[1.8.1]: https://github.com/bsc9865/hort/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/bsc9865/hort/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/bsc9865/hort/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/bsc9865/hort/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/bsc9865/hort/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/bsc9865/hort/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/bsc9865/hort/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/bsc9865/hort/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/bsc9865/hort/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/bsc9865/hort/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/bsc9865/hort/releases/tag/v1.0.0
