# Hort user guide

This guide is for everyone who uses Hort day to day. Setting up and running a Hort server is
covered in the [administrator guide](admin-guide.md).

Hort brings four tools together:

| Area        | What it is for                                                                      |
| ----------- | ----------------------------------------------------------------------------------- |
| **Cockpit** | Your start page: the links you use every day, in tabs, groups and columns.          |
| **Library** | Everything you ever saved – with tags, collections, notes, search and the catalog.  |
| **Archive** | A permanent copy of every page, a clean reader view, highlights.                    |
| **Finder**  | One search for everything, from the web app, the browser's address bar or a hotkey. |

Everything works with the keyboard; press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd>
on a Mac) anywhere to open the command palette.

---

## Contents

1. [First steps](#1-first-steps)
2. [Saving things](#2-saving-things)
3. [The cockpit](#3-the-cockpit)
4. [The library](#4-the-library)
5. [Finding things](#5-finding-things)
6. [Archive, reader and highlights](#6-archive-reader-and-highlights)
7. [Keeping the library alive](#7-keeping-the-library-alive)
8. [Rules: automatic tidying](#8-rules-automatic-tidying)
9. [Sharing](#9-sharing)
10. [AI features (optional)](#10-ai-features-optional)
11. [The browser extension](#11-the-browser-extension)
12. [Apps: phone, desktop and offline](#12-apps-phone-desktop-and-offline)
13. [Your data: import and export](#13-your-data-import-and-export)
14. [Account and security](#14-account-and-security)
15. [Keyboard shortcuts](#15-keyboard-shortcuts)
16. [Questions and answers](#16-questions-and-answers)

---

## 1. First steps

### Signing in

Open the address of your Hort (your administrator gives it to you, e.g.
`https://hort.example.org`). Sign in with e-mail and password, or create your account with the
invite link you received. On the very first start of a new server, the first account created
becomes the administrator.

If your company uses single sign-on, the sign-in page shows a button such as **Sign in with
Company account**: it takes you to your company sign-in and back. Use the same button on an
invite link to join.

Forgot your password? Use **Forgot your password?** on the sign-in page: with e-mail set up on
your server it sends you a reset link; otherwise it tells you to ask your administrator for one.

### Language, theme and look

**Settings** (in the navigation, or <kbd>Ctrl</kbd>+<kbd>K</kbd> → "Go to settings") are grouped in
categories – on the left on a computer, as a list first on a phone. Under **Appearance**:

- **Language**: English or German.
- **Theme**: light, dark or following your system.
- **Appearance**: accent color (default **Petrol**) and more contrast; advanced users can add
  their own CSS (**Advanced → Custom CSS**; add `?nocss` to the address if something breaks).

To sign out, use the round button with your initial at the top right (**Account**); it also
shows which account you are signed in with.

### Import what you already have

Coming from your browser, Bookmark Ninja, Raindrop, Pocket, Pinboard, Linkwarden, Karakeep or
another tool? **Settings → Import & export → Import** takes their export file – see
[section 13](#13-your-data-import-and-export). Folders become collections (the folders in your
browser's bookmarks bar become top-level ones), tags and notes are kept, duplicates are merged.

### Help

This guide is built into Hort: **Help** in the account menu, at the top of **Settings**, with
<kbd>?</kbd> anywhere or <kbd>Ctrl</kbd>+<kbd>K</kbd> → "Open help". It works offline and in the
desktop and iPhone app. **Search the guide** finds every section that contains your words;
administrators also find the **Administrator guide** there.

The small **?** next to a page title or a setting opens the matching part of this guide in a
panel at the side – you stay where you are; **Open in the guide** shows the whole chapter. In the
reader view it is in the **…** menu.

A new account starts with a **quick tour**: six short steps on the real interface – saving, the
cockpit, sorting, searching, the command palette – with small animations for drag and drop.
**Skip** or <kbd>Esc</kbd> ends it, the arrow keys page through; **Start the quick tour** on the
**Help** page (or in the command palette) shows it again.

---

## 2. Saving things

### In the web app

Press <kbd>N</kbd> or the **Add** button. Choose what to save:

- **Link** – paste the address. Title, description, icon and preview image are fetched by the
  server in the background; you can add tags, a note (Markdown), collections and a cockpit
  group right away. If the address is already saved, Hort tells you instead of saving it twice.
- **Note** – a title and Markdown text without a web address.
- **File** – images, PDFs and other files (up to 25 MB unless your administrator changed it).
  The text of PDFs and e-books (EPUB) becomes searchable; images get their main color measured, so
  `color:blue` finds them.

The dialog shows address, title, tags, collections and the cockpit group. Description, note,
reminder, page watching and library or catalog are under **More options** (left in the button bar); the dialog remembers
whether you keep them open, and opens them for a bookmark that already uses them.

### With the browser extension

The most comfortable way on a computer: click the Hort icon (or press
<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>) on any page and save it with tags, note and
target. Details in [section 11](#11-the-browser-extension).

### With the bookmarklet

For browsers without the extension: **Settings → Apps & devices → Bookmarklet** shows a button to drag into your
bookmarks bar. Clicking it on any page opens a small save window.

### From your phone

- **Android**: install Hort as an app (see [section 12](#12-apps-phone-desktop-and-offline)), then
  use **Share → Hort** in any app.
- **iPhone and iPad**: set up the "Save to Hort" Shortcut once, then use **Share → Save to
  Hort**: [iOS Shortcut guide](ios-shortcut.md).

### By e-mail

If your administrator set up a mailbox, **Settings → Notifications → Save by e-mail** shows your personal
address. Forward or send any mail to it: every link in the mail is saved (the subject becomes
the title when there is exactly one link). **New address** makes the old one stop working.

---

## 3. The cockpit

The cockpit is your start page (the first page after signing in, and optionally your browser's
new-tab page). It is made of **tabs** → **groups** → **links**. Links in the cockpit are your
library bookmarks, not copies: change a title in one place and it changes everywhere.

### Building your cockpit

- **New tab** – name, color and 1 to 6 columns.
- **New group** inside a tab – name, color and column.
- **Add link** in a group – paste an address, or type a name and pick a bookmark you already
  saved (**From your library**; <kbd>Enter</kbd> takes the first).
- Starting from an import? **Create from collections** (in the empty cockpit, after an import
  under **Build your cockpit from them**, or <kbd>Ctrl</kbd>+<kbd>K</kbd> → "Create cockpit from
  collections") turns your bookmarks into links. Choose the layout: **One tab, each collection a
  group** (good for simple folders – everything side by side on one page) or **A tab for each
  collection** (its sub-collections become the groups; links lying directly in it go into a group
  **More links**). Your collections stay unchanged.
- A new account is greeted with **Welcome to Hort**: what cockpit, library and catalog are, and
  three ways to start – **Bring your browser bookmarks** (the quickest), **Save a first page**
  and **Start empty**. An empty cockpit with bookmarks but no collections offers **Import
  bookmarks**.

### Arranging

- **Drag and drop** links within and between groups, groups between columns, and tabs in the
  tab bar. Drop a link on another tab to move it there. Moving a link to another group can be
  undone from the notice. On a phone, the cockpit's actions (new group, edit tab, share, new
  tab) are in **Edit**.
- Each link has a **…** menu (on hover or keyboard focus; always on touch screens): **Edit**,
  **Move to another group…**, **Move to catalog** and **Remove from the cockpit** (with Undo;
  the bookmark stays in your library).
- Without a mouse: each link, group and tab has **Move** controls (up/down, other group,
  position) in its edit dialog; the group dialog deletes the group with **Delete group…**.
- A group's name, color and order: the pencil next to its name.
- **Order of links** per group: manual or alphabetical.
- Colors for tabs, groups and single links.

### Using it

- Click a link to open it (Hort counts the visit if you allow it, see
  [section 7](#7-keeping-the-library-alive)).
- Press <kbd>F</kbd> to filter: type a few letters, <kbd>Enter</kbd> opens the first match,
  <kbd>Esc</kbd> clears. Matches in other tabs are shown with a jump link.
- Many tabs? The tab bar scrolls; **All tabs** lists them with a search.

Deleting a tab or group never deletes bookmarks – they stay in your library.

---

## 4. The library

**Library** shows everything you saved, newest first. Under **Layout** you choose how:
**Compact** (the default: one line per bookmark – title, description, site, date, collections
and tags), **List** (everything at a glance: badges, notes, summaries, link checks),
**Cards** (with preview images) or **Moodboard** (preview images as large as they come, in
columns – good for pictures and visual sites). **Sort** orders the list: **Newest first** (the
default), **Oldest first**, **Title A–Z**, **Website A–Z**, **Most opened** or **Last opened**
(the last two count how often you open a bookmark from Hort, see
[section 7](#7-keeping-the-library-alive)); searches keep their own order. Each collection
remembers its own layout and order, the others follow the general one – in your account, so on
every device. **Apply to all collections** (inside a collection) makes its layout and order the
general one and drops the other collections' own choices. **Filters** opens the filters (tag, site, type, read state,
dates …); they stay open while one is set. A click anywhere on an entry opens its link in a new
tab. In the compact layout, the frequent actions (edit, add to cockpit, archive, trash) appear
when you point at an entry or move to it with the keyboard; the **…** button next to it holds
the rest – catalog, read, similar, **Mark as read**, **Pin**. On a phone the **…** button holds
all of them. **Add to cockpit** places a bookmark in a cockpit group; choose **+ New group …** there to
create the group – and, if needed, its tab – right away.

### Views

- **Library** – your active bookmarks.
- **Catalog** – a quiet place for links you rarely need but want to keep. They do not clutter
  the library or the cockpit, but search still finds them. One click moves a bookmark into the
  catalog and back (**Back to cockpit** restores its cockpit places).
- **Trash** – deleted bookmarks, restorable; emptied automatically after the number of days you
  choose in **Settings → Bookmarks → Trash**.
- **Tools** – a menu with the pages that work on the whole library: **Duplicates**, **Tags**,
  **Highlights**, **Rules**, **Ask** (with AI), **Rediscover** and **Tidy up**.

### Editing a bookmark

Open its menu and choose **Edit**: title, address, description, note (Markdown with preview),
tags, collections, read state (Unread / Reading / Read), pinned, reminder date. The detail area
also shows its cockpit places, archive state, link check result and highlights.

### Tags

- Type a tag and pick from the suggestions; new tags are created as you go.
- Tags can be **nested** (a tag inside another tag) and have colors; `tag:dev` also finds the
  bookmarks of its child tags.
- **Tags** page (<kbd>Ctrl</kbd>+<kbd>K</kbd> → "Manage tags"): rename, nest, color, **merge**
  two tags into one, delete – with undo.

### Collections

Collections are folders that can be nested and – unlike folders – a bookmark can be in several
of them. Create them in the sidebar, give them a **Symbol** and a color, and drag bookmarks onto
them. **Smart lists** are collections defined by a search (e.g. `tag:recipe is:unread`) and fill
themselves.

For the **Symbol**, **Search symbols** finds every emoji by its English or German name – "dog"
or "Hund" finds 🐕 🐶 🦮 🐩, "italy" the flag. Without a search, **Suggested** shows common ones and
the **Category** list everything else (animals, food, travel, flags …). **Or another emoji** takes
one from your system's emoji picker (<kbd>Ctrl</kbd>+<kbd>⌘</kbd>+<kbd>Space</kbd> on a Mac,
<kbd>Windows</kbd>+<kbd>.</kbd> on Windows).

**…** (next to **Share**) **→ Merge with another collection…** moves all its bookmarks and sub-collections
into the chosen one and then deletes it – handy after an import with similar folders. The **…**
menu next to **New collection** has **Expand all**, **Collapse all** and **Sort by name** (every
level, alphabetically).

To rearrange collections, **drag** them in the list on the left: onto the upper or lower edge of
another collection to put it before or after it, onto its middle to put it inside, onto **All
bookmarks** (it then reads **Drop here: top level**) to bring it to the top level. On a phone,
press and hold a collection before dragging. With the keyboard, select a collection and press
<kbd>Alt</kbd> with the arrow keys: up and down reorder, right moves it into the collection above,
left takes it out of its parent. **Undo** in the message puts it back.

Bookmarks go into a collection the same way: **drag** a bookmark by its title, its picture or the
grip (⋮⋮) at the start of its row from the list onto a collection on the left. It then lies only in that collection; hold <kbd>Alt</kbd>
(<kbd>⌥</kbd> on a Mac) while dropping to add it and keep its other collections. While you are
selecting (**Select**), dragging one of the selected bookmarks takes all of them along. Resting on
a closed collection opens it. **Undo** in the message puts them back. Without a mouse: **Select**,
then **Collection…**.

To delete by dragging, drag a bookmark (or the selected ones) onto **Drop here: move to the trash**
– the zone appears at the bottom of the window as soon as you start dragging, in every layout.
**Undo** in the message brings them back; without a mouse use **Move to trash** or **Select**.

**Delete collection** (in the **…** above the list when a collection is selected) deletes it with all its
sub-collections. You choose what happens to the bookmarks: **Keep the bookmarks** (they stay in
the library) or **Delete the bookmarks too** (they go to the trash, where you can restore
them).

### Doing many things at once

**Select** above any list, tick bookmarks (Shift+click for a range) and then add, remove or
replace tags, move them to a collection, set their **Read state…**, place them in a cockpit
group with **To cockpit…**, or send them to the catalog or the trash. Only web links go into the
cockpit; bookmarks from the catalog move back to the library. Every bulk change can be
**undone** from the message that follows.

**Select all** takes the bookmarks loaded so far (50 at a time). When the view holds more, the
next button selects all of them (**Select all 400 in this view**; up to 1000 at once).

### Duplicates

<kbd>Ctrl</kbd>+<kbd>K</kbd> → "Find duplicates" lists bookmarks with the same address (even
when written differently, e.g. with tracking parameters). **Merge** keeps one and combines tags,
notes and collections of all.

### Dead links

Hort checks your links in the background (you can switch it off in **Settings → Bookmarks → Dead links**).
Broken links get a badge; for those, Hort offers the **archived copy** – and, if you allow it,
a copy from the Wayback Machine. Links that moved elsewhere show the new address with **Use new
address**. "Show broken links" lists them all. With **Also send new bookmarks to the Wayback
Machine** (same place, off by default), archive.org keeps a public copy of every new page –
never of addresses in your home network or intranet.

### Reminders

Give a bookmark a **reminder date** and it resurfaces on that day under **Rediscover** (and in
your e-mail digest if you chose one).

---

## 5. Finding things

### The search box

Press <kbd>/</kbd> to jump to the search box. Hort searches titles, addresses, descriptions,
notes, tags – and the full text of archived pages, uploaded PDFs and e-books. The beginning of a word is
enough (`typ` finds "TypeScript"); umlauts and accents do not matter. From three letters on,
words are also found inside titles, descriptions, addresses and tags (`funk` finds
"Amateurfunk") – after the other results. When nothing matches, Hort tries the front part of
your words and offers what it finds under **Did you mean …?** (a typo like `wikipeda` still
finds Wikipedia).

**Also found** above the results lists collections and tags whose names match, and highlights
whose text matches – each leads straight there.

Above the results, choose where to look: **Everything**, **Title & tags** (also address,
description and note), **Full text** (archived pages and PDFs) or – with AI search switched on –
**By meaning**. Each result says how it was found (**Title & tags**, **Full text** or
**Meaning**), and the count shows how long the search took.

Narrow it down with **operators** (combine as many as you like; put a `-` in front to exclude):

| Operator                                | Finds                                                 |
| --------------------------------------- | ----------------------------------------------------- |
| `"exact phrase"`                        | the words in this order                               |
| `-word`                                 | without this word                                     |
| `tag:dev` · `tag:"mail client"`         | with this tag (and its sub-tags)                      |
| `in:Work` · `in:"Work / Tools"`         | in this collection (and its sub-collections)          |
| `site:github.com`                       | from this site, including subdomains                  |
| `url:docs`                              | with this part in the address                         |
| `is:unread` · `is:read` · `is:pinned`   | by read state, pinned                                 |
| `is:catalog` · `is:trashed`             | in the catalog / in the trash                         |
| `is:broken` · `is:redirect`             | dead or moved links                                   |
| `is:archived`                           | with an archived copy                                 |
| `is:reminder` · `is:due`                | with a reminder / whose reminder date has come        |
| `is:watched` · `is:changed`             | watched pages / pages that changed                    |
| `type:note` · `type:pdf` · `type:image` | by type (link, note, image, pdf, file)                |
| `after:2024-01-01` · `before:30d`       | saved after/before a date or a time ago               |
| `opened:30d` · `-opened:6m` · `opens:5` | opened recently / not for 6 months / at least 5 times |
| `is:unopened`                           | never opened                                          |
| `archive:only` · `archive:no`           | words only in archived page text / only elsewhere     |
| `color:blue` (German: `farbe:blau`)     | images by their main color                            |
| `source:email`                          | saved by e-mail (also `extension`, `import`, `api` …) |

A command Hort knows under another name, such as `collection:` for `in:`, is searched as plain
text; a line above the results offers the right one to click.

The full list: [search syntax](search.md). If your administrator switched on AI, search also
understands meaning ("articles about sleeping better" finds pages that never use those words),
and **Similar** on any bookmark finds related ones.

### Command palette

<kbd>Ctrl</kbd>+<kbd>K</kbd> opens a box for everything: go to any page, open a collection or
cockpit tab, find a bookmark and open it, change theme or language, run actions. When a
bookmark's name starts with what you type, it comes first: <kbd>Enter</kbd> opens it right away
(**Search library for …** is the next entry). A typo still finds it: when nothing matches, the
palette tries the front parts of your words and lists what it finds under **Did you mean …?**.

### From the browser

With the extension:

- type `hort` and a space in the address bar, then your search;
- or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> for a quick-find window.

---

## 6. Archive, reader and highlights

### The archive

Hort keeps a copy of every page you save (if you leave **Settings → Bookmarks → Archive → Archive new
bookmarks automatically** on): the complete page as one file, a **reader view**, a
**screenshot** and optionally a **PDF**. Open it with **Page copy** on a bookmark. When the
original disappears, your copy stays. You can exclude domains (e.g. your bank) and let pages
that ask not to be archived be skipped.

### Reader view

**Reader view** opens the article without ads and clutter. Choose font, size (<kbd>+</kbd> /
<kbd>-</kbd>), width and color theme. Hort remembers where you stopped and marks the article as
read when you reach the end.

### Highlights

Select text in the reader and pick a color; add a note to a highlight if you like. Press
<kbd>H</kbd> to see the highlights of the article. All highlights of all articles are on the
**Highlights** page, searchable.

With the extension you can also highlight **directly on the live page** – see
[section 11](#11-the-browser-extension).

### Review highlights

**Review highlights** shows your highlights again at growing intervals (spaced repetition), so
what you marked stays in your memory. Rate each card by how well you remembered it.

### Page changes

Turn on **Watch the page for changes** for a bookmark and Hort compares the page regularly.
Changed pages get a badge and appear under **Rediscover → Changed pages**, with the changes
shown side by side.

---

## 7. Keeping the library alive

Bookmark collections tend to become graveyards. Hort helps against that – always as
suggestions, nothing changes without you.

- **Usage** (**Settings → Bookmarks → Usage**): Hort can count when you open a bookmark (stored only on
  your server). You can turn this off.
- **Tidy up**: bookmarks you use often are suggested for the cockpit; those not opened for
  months are suggested for the catalog.
- **Rediscover**: due reminders, the next 7 days, **On this day** (what you saved on this date
  in earlier years), random finds (the same all day) and changed pages. On this day and random
  finds start once your account is two weeks old, so a fresh import does not fill them.
- **Tidy up tags and collections**: finds similar tags to merge, unused tags, empty
  collections and addresses saved more than once, and proposes fixes you can accept one by one
  (with undo).
- **E-mail digest** (**Settings → Notifications**, if your server sends e-mail): a daily or
  weekly mail with due reminders and rediscoveries.

---

## 8. Rules: automatic tidying

**Rules** (<kbd>Ctrl</kbd>+<kbd>K</kbd> → "Open rules") do routine work for you:

- **When**: on save, or on a schedule.
- **If**: a search query – any of the operators from [section 5](#5-finding-things), e.g.
  `site:github.com`, `url:recipe`, `"release notes"`, `source:email`, `type:pdf`.
- **Then** (up to ten actions): add or remove tags, add to or move to a collection, add to a
  cockpit group, archive the page, move to the catalog, mark as read, pin.

The **preview** shows which bookmarks a rule would affect before you save it. **Run now**
applies it to existing bookmarks – with undo. Examples: [rules guide](rules.md).

---

## 9. Sharing

- **Public link** for a collection or a cockpit tab: read-only, optionally with a password and
  an expiry date. For a collection it is the second tab of **Share**. Manage all links under **Settings → Sharing → Shared links**.
- **Share with people** (a collection's **Share → With people**) for other accounts on the same server:
  viewers read; editors also add, change and remove; admins also manage the people. Shared
  collections appear under **Shared with me**.
- **RSS feed** for a collection or smart list, to follow it in any feed reader.
- Your administrator can turn public links and feeds off for the whole server; the share
  dialog then says so.

---

## 10. AI features (optional)

AI is off unless your administrator switched it on – and even then it only **suggests**; you
decide. It runs on a model your administrator chose, often entirely on your own server.

- **Semantic search** and **Similar**: search by meaning.
- **Suggested tags** on new bookmarks: accept or reject with one click. Hort learns from your
  decisions.
- **Summary** of an archived article, on request.
- **Ask your library**: ask a question in your own words; the answer cites the bookmarks it is
  based on.
- **Sort into collections**: proposals where bookmarks without a collection could go.

Turn any of these off for yourself under **Settings → AI → AI features**.

---

## 11. The browser extension

Available for Chrome, Edge, Firefox and Safari on the Mac (installation: [extension guide](extension.md)). On first
use, enter your Hort address in the extension's options and click **Connect with Hort**, then
**Connect** in the Hort tab that opens; the extension gets its own API token. An API token you
create yourself (**Settings → Security & API → API tokens → New token**) works too.
**Settings → Apps & devices → Browser extension** lists these steps with your address and links.
On a Mac, the **Hort desktop app brings the extension for Safari** along: open the app once, then
switch on **Hort** in Safari → Settings → Extensions. Safari has no address-bar keyword and no
bookmark sync; everything else works the same.

| Feature                     | How                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Save the current page       | Toolbar icon or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>; tags, note, collection, cockpit group, catalog |
| "Already saved"             | The popup shows it and lets you edit the existing bookmark instead                                           |
| Pages behind a login        | Tick **Archive the page as I see it**: the archive copy is made from the page in your browser                |
| Save all tabs of a window   | **Save all tabs**, optionally into a new collection                                                          |
| Restore a session           | Opens all bookmarks of a collection as tabs in a new window                                                  |
| Quick find                  | `hort` + space in the address bar, or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>                           |
| Highlight on the page       | **Highlight on this page**, select text, **Highlight in Hort**                                               |
| Sync with browser bookmarks | Options page: keeps one browser folder and one collection the same                                           |
| Cockpit as new tab          | Install the "Hort – cockpit new tab" variant                                                                 |

**Sync with browser bookmarks**: new bookmarks go to the other side; one deleted in the browser
only leaves the collection (it stays in Hort); one removed from the collection disappears from
the browser folder. Runs every 15 minutes and after changes. To sync your whole bookmark tree
across browsers, use [Floccus](floccus.md).

---

## 12. Apps: phone, desktop and offline

Hort adapts to small screens (navigation at the bottom, large touch targets).

- **Install as an app**: **Settings → Apps & devices → App → Install** (Android, Chrome, Edge), or in Safari
  **Share → Add to Home Screen** (iPhone, iPad).
- **Read offline**: **Settings → Apps & devices → Read offline** keeps your pinned and unread articles (up to 100) on this device. Without a connection, open **Read articles kept offline** or go to
  `/offline`. They are deleted when you sign out.

### Desktop app (Windows, macOS, Linux)

The desktop app shows your Hort in its own window and adds a hotkey that finds a bookmark from
anywhere. Your bookmarks stay on your server; the app only keeps a copy of what you loaded.

- **Install**: your administrator tells you where to download it – a `.dmg` for macOS, an
  `.msi` or `.exe` for Windows, an `.AppImage` or `.deb` for Linux. On a Mac, drag Hort into
  Applications and open it as usual. The Windows and Linux packages are not signed yet: on
  Windows choose **More info → Run anyway** when it warns on the first start.
- **Connect**: on the first start, enter the address of your Hort server – the one you open in
  the browser – and click **Connect**. Then sign in with your password, or click **Sign in
  with the browser**: your browser opens Hort, you click **Connect** there and the app is
  signed in. This also works with your company's single sign-on.
- **Quick find**: <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd>
  (<kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>Space</kbd> on a Mac) opens a small search window from any
  program. It shows your cockpit links right away and searches the library as you type.
  <kbd>↑</kbd>/<kbd>↓</kbd> choose, <kbd>Enter</kbd> opens the link in your browser,
  <kbd>Alt</kbd>+<kbd>Enter</kbd> shows the search in Hort, <kbd>Esc</kbd> closes it. Change
  the hotkey in **Settings → Apps & devices → Desktop app**.
- **In the background**: closing the window keeps Hort in the menu bar (macOS) or the
  notification area (Windows, Linux), so the hotkey keeps working. Its menu has **Open Hort**,
  **Quick find**, **Start at login** and **Quit Hort**.
- **Without a connection**: the app shows the data it loaded last – cockpit, lists, articles
  you opened – with a notice, and continues by itself once the server answers again. You can
  keep working: save, edit and delete bookmarks, create and rename tags and collections,
  change the cockpit. Your changes show at once; a notice counts those waiting for the server,
  and they are sent by themselves when it answers again – even after restarting the app. If
  the same thing was changed elsewhere meanwhile, the change that reaches the server last wins
  for each field. A change to something deleted meanwhile is listed in a notice instead of
  being lost. Things that need the server (AI, archiving, import and export, administration)
  wait for the connection.
- Changes made elsewhere (in the browser, with the extension, on another computer) appear
  within a minute.
- Links to other sites open in your normal browser; exports and other downloads go to your
  Downloads folder. A message names the saved file; **Show in Finder** (**Show in folder** on
  Windows and Linux) opens the folder with the file selected.
- **Several servers** (e.g. work and home): **Settings → Apps & devices → Desktop app → Add server**,
  then sign in there once. Each server keeps its own sign-in, data and waiting changes. With
  more than one, the header shows **Server: …** – click it to switch; the command palette
  (**Switch to server “…”**), the menu bar or notification area icon and the sign-in page switch
  too. In the list you can **Rename** and **Remove** a server. In the browser you need none of
  this: each server has its own address.
- **Updates**: on the first start the app asks whether it may look for new versions by itself.
  With **Yes, check automatically** it asks GitHub once a day; with **No** it asks nothing. When
  there is a new version, click **Update and restart**. You can change your answer under
  **Settings → Apps & devices → Desktop app → Look for updates automatically**, and **Check for updates** looks
  right away.

---

## 13. Your data: import and export

Your data belongs to you – you can take all of it with you at any time.

### Import (Settings → Import)

Hort recognizes the format by itself. **How to get the file from your browser** (a fold-out
below the introduction) shows where Chrome, Edge, Firefox and Safari export their bookmarks;
the other services and the Hacker News favorites are under **Other services**.

| From                                     | File                                                |
| ---------------------------------------- | --------------------------------------------------- |
| Chrome, Firefox, Safari, Edge            | exported bookmarks (HTML)                           |
| Bookmark Ninja and most other tools      | HTML export                                         |
| Raindrop.io                              | CSV                                                 |
| Pocket                                   | CSV/ZIP or HTML                                     |
| Pinboard, Linkwarden, Karakeep, Omnivore | JSON (Omnivore also ZIP)                            |
| Instapaper                               | CSV                                                 |
| X/Twitter, Reddit, YouTube (Takeout)     | archive files (bookmarks, saved posts, Watch later) |
| Hacker News                              | **Fetch favorites** with your user name             |
| Hort                                     | JSON export (complete restore)                      |
| Hort, spreadsheets                       | CSV with a `url` column (Hort's CSV export too)     |

Importing twice does not create duplicates. Details: [import guide](import.md).

### Export (Settings → Export)

- **HTML** – for any browser or bookmark tool.
- **JSON** – everything Hort knows (tags, collections, cockpit, notes, highlights, rules …);
  the complete backup of your account.
- **CSV** – for spreadsheets.
- **Markdown** and **Obsidian** – one note per bookmark, with highlights.
- **E-book (EPUB)** for e-readers: in the reader view for one article, or in a collection's
  **…** menu for all its articles with a reader view (newest first, sub-collections included).
- **E-reader apps** (KOReader, Thorium, Moon+ Reader …) can browse your articles themselves
  through Hort's OPDS catalog: **Settings → Security & API → API tokens → Read on an e-reader
  (OPDS)** shows the address and **Create a token for the e-reader** makes the password.
  Details: [OPDS guide](opds.md).

### Subscribing to feeds (Settings → Import & export)

**Subscribe to feeds** follows an RSS or Atom feed – a blog, a news site, a YouTube channel:
paste the **Feed address** (the website's own address works too – Hort finds the feed it
names), choose a collection and tags if you like, and **Subscribe**. Hort
saves the newest five articles right away and then every new one, about hourly. Each feed can
be checked at once (**Check now**), paused or ended (**Unsubscribe**); the saved bookmarks stay.
An article you delete does not come back.

### Automatic backup (Settings → Import & export)

**Automatic backup** puts your JSON export into a WebDAV folder of yours – daily or weekly, e.g.
in your Nextcloud (`https://your-cloud/remote.php/dav/files/NAME/Hort`). Enter the folder, your
user name and preferably an app password (it is never shown again), choose how many backups to
keep (**Keep the last backups (number)**), and **Save**; **Back up now** tries it right away. Addresses in your home network only
work if your administrator allows them, and administrators can switch personal backups off.

---

## 14. Account and security

- **Two-factor sign-in** (**Settings → Security & API → Two-factor sign-in**): a 6-digit code from an
  authenticator app after the password. Keep the ten recovery codes somewhere safe.
- **API tokens** (**Settings → Security & API → API tokens**): for the extension, scripts, Floccus and AI
  assistants (MCP). Give each its own token, choose **Read only** or **Read and write**, and revoke it when
  no longer needed.
- **Webhooks**: notify other services when bookmarks are created, changed or deleted.
- Hort loads nothing from third parties in your browser: icons and previews are fetched by your
  server.

---

## 15. Keyboard shortcuts

| Keys                                              | Where                   | Action                     |
| ------------------------------------------------- | ----------------------- | -------------------------- |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd>       | everywhere              | command palette            |
| <kbd>/</kbd>                                      | everywhere              | jump to search             |
| <kbd>N</kbd>                                      | everywhere              | add bookmark, note or file |
| <kbd>?</kbd>                                      | everywhere              | open help                  |
| <kbd>F</kbd>                                      | cockpit                 | filter links               |
| <kbd>Enter</kbd> / <kbd>Esc</kbd>                 | cockpit filter          | open first match / clear   |
| <kbd>H</kbd>                                      | reader                  | show highlights            |
| <kbd>+</kbd> / <kbd>-</kbd>                       | reader                  | larger / smaller text      |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>      | browser (extension)     | save the current page      |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>      | browser (extension)     | quick find                 |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> | anywhere (desktop app)  | quick find                 |
| `hort` + space                                    | address bar (extension) | search Hort                |

Every button and dialog can be reached with <kbd>Tab</kbd>, <kbd>Enter</kbd> and the arrow keys.

---

## 16. Questions and answers

**Does deleting a cockpit tab delete my bookmarks?** No. Tabs and groups only arrange
bookmarks; they stay in the library.

**What is the difference between catalog and trash?** The catalog keeps links you want but
rarely use; the trash is for links you want to get rid of and is emptied automatically.

**A page was not archived.** Some pages block automated visits or ask not to be archived. Try
**Update the copy**; if it keeps failing, the reader view and screenshot may be unavailable for
that site.

**Why is the title empty right after saving?** The server fetches title and preview in the
background; they appear within seconds.

**Can others see my bookmarks?** Only what you share. The app shows administrators accounts,
not libraries – but whoever runs the server can technically reach the database and the
backups, so use a Hort run by someone you trust (or run your own).

**How do I get everything out?** **Settings → Import & export → Export → JSON** (complete) or HTML (for other
tools).
