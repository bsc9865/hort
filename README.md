<p align="center"><img src="docs/logo.svg" width="96" height="96" alt="Hort logo"></p>

# Hort

**A free, open-source, self-hostable bookmark manager.**

Hort (German for _treasure_ and _refuge_ – in English it echoes _hoard_) aims to combine
what today takes four separate tools:

1. **Cockpit** – a fast visual dashboard (new-tab page) for the links you use daily.
2. **Library** – every bookmark you ever saved, with tags, nested collections and notes.
3. **Archive** – a permanent copy of every page, so dead links never lose their content.
4. **Finder** – one search box for keyword, full-text and semantic search.

> **Status: stable (version 1.x).** Server (Docker), web app, browser extension, desktop app
> for Windows, macOS and Linux, and an iPhone app in testing. What is planned next is in the
> [roadmap](docs/ROADMAP.md); changes per release in the [changelog](CHANGELOG.md).

## Guides

- **User guide**: [English](docs/user-guide.md) · [Deutsch](docs/user-guide.de.md)
- **Administrator guide** (installation, operation): [English](docs/admin-guide.md) ·
  [Deutsch](docs/admin-guide.de.md)
- **Code signing policy** (how release packages are signed): [docs/code-signing-policy.md](docs/code-signing-policy.md)
- **Product overview** with a comparison to other tools (bilingual page):
  [docs/flyer/hort-flyer.html](docs/flyer/hort-flyer.html)

## Principles

- **Free and open source** – AGPL-3.0, no paid tiers, no telemetry, no tracking.
- **Your data is yours** – full export in open formats at any time.
- **Self-hosting first** – one `docker compose up`, SQLite, no external services.
- **Private by default** – the browser never talks to third parties; AI features (later) are
  optional, off by default and work with local models.
- **Fast, keyboard-first and accessible** (WCAG 2.2 AA), **API-first**, **German and English**.

## Quick start (Docker)

Requirements: [Docker](https://docs.docker.com/get-docker/) with Compose.

```sh
git clone https://github.com/bsc9865/hort.git
cd hort
docker compose up -d
```

Open <http://localhost:3000> and create the first account – **it becomes the administrator**.
Afterwards registration is closed.

Update to a newer version:

```sh
git pull
docker compose up -d --build
```

Database migrations run automatically on start.

From the first release on, every version is also published as a ready-made image for amd64 and
arm64 (`ghcr.io/bsc9865/hort:1`, see [CHANGELOG.md](CHANGELOG.md)): replace `build: .` in
`docker-compose.yml` with `image: ghcr.io/bsc9865/hort:1` and update with
`docker compose pull && docker compose up -d`. How releases are made: [docs/releasing.md](docs/releasing.md).

## Configuration

All settings are environment variables (in `docker-compose.yml` or a `.env` file next to it).

| Variable                                | Default                    | Description                                                                                                               |
| --------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `HORT_PORT`                             | `3000`                     | Host port published by `docker-compose.yml`.                                                                              |
| `PUBLIC_URL`                            | –                          | Public base URL, e.g. `https://hort.example.org`. Enables secure cookies and a correct origin check.                      |
| `TRUST_PROXY`                           | `false`                    | Trust `X-Forwarded-For/-Proto/-Host` from a reverse proxy (client IPs for rate limiting, HTTPS detection).                |
| `ALLOW_PRIVATE_NETWORKS`                | `false`                    | Allow fetching pages in private networks (e.g. a home-lab wiki). Off by default to prevent server-side request forgery.   |
| `LINK_CHECK`                            | `true`                     | Check saved links for dead pages in the background (users can also turn it off in their settings).                        |
| `ARCHIVE`                               | `true`                     | Archive saved pages with the bundled headless Chromium (users choose in their settings what is archived).                 |
| `CHROMIUM_PATH`                         | image: headless Chromium   | Browser used for archiving.                                                                                               |
| `AI_DISABLED`                           | `false`                    | Turn all AI features off for good and hide them (AI is optional and off by default anyway; see [docs/ai.md](docs/ai.md)). |
| `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY` | –                          | Outgoing proxy for networks without direct web access, see the [administrator guide](docs/admin-guide.md).                |
| `UPLOAD_MAX_MB`                         | `25`                       | Largest file upload in MB (notes and files, see [ADR 0060](docs/adr/0060-notes-and-uploads.md)).                          |
| `PORT`                                  | `3000`                     | Port inside the container.                                                                                                |
| `HOST`                                  | `0.0.0.0`                  | Bind address.                                                                                                             |
| `DATA_DIR`                              | `/data` (Docker), `./data` | Database and (later) archived pages.                                                                                      |
| `WEB_DIR`                               | bundled web app            | Directory of the built web app.                                                                                           |
| `NODE_ENV`                              | `production`               | `development`, `production` or `test`.                                                                                    |
| `TZ`                                    | `UTC`                      | Time zone for scheduled backups, e.g. `Europe/Berlin`.                                                                    |

### Behind a reverse proxy (HTTPS)

Terminate TLS in your proxy (Caddy, Traefik, nginx …), forward to port 3000 and set:

```sh
PUBLIC_URL=https://hort.example.org
TRUST_PROXY=true   # only if the proxy sets X-Forwarded-* headers
```

Example for Caddy:

```
hort.example.org {
  reverse_proxy localhost:3000
}
```

### Backup

**Settings → Automatic backups** (administrators) writes a backup on a schedule – a consistent
database snapshot plus a JSON export per user, as one ZIP – to a local folder, a WebDAV server
(Nextcloud, NAS) or S3-compatible storage, and keeps the last N. Details and restoring:
[docs/backup.md](docs/backup.md).

Everything lives in the `hort-data` volume (`/data/hort.db`, plus archived pages, images and
uploads). For a manual copy of the whole volume, stop the container briefly (on shutdown the
database is checkpointed into a single file):

```sh
docker compose stop hort
docker run --rm -v hort_hort-data:/data -v "$PWD":/backup debian:trixie-slim \
  tar czf /backup/hort-data-$(date +%F).tar.gz -C /data .
docker compose start hort
```

Using a bind mount (e.g. `./data:/data`) instead of the named volume? Make it writable for the
container user: `sudo chown 1000:1000 ./data`.

## Cockpit

Press <kbd>F</kbd> on the cockpit and type to filter its links (title, address, group name);
<kbd>Enter</kbd> opens the first match, each tab shows its number of matches. Many tabs stay in
one scrolling row, with **All tabs** to find any of them.

## Catalog

Rarely used links go to the catalog: drag a cockpit link onto the catalog drop zone or use
"Move to catalog" in the group dialog. They disappear from the cockpit but stay searchable, and
"Back to cockpit" (Library → Catalog) puts them back exactly where they were.

## Notes and files

**Add** also saves a **note** (Markdown) or uploads a **file** – images, PDFs and anything else up
to 25 MB (`UPLOAD_MAX_MB`). The text of PDFs is searchable. They get tags and collections like links; uploads are part of the
backup.

## Saving from the browser

**Settings → Bookmarklet** gives you a button for the bookmarks bar that works in every browser.
The browser extension for Chrome, Edge and Firefox saves with tags, note, collections and a
cockpit group in one step, saves all tabs of a window at once, finds bookmarks from the address
bar (type `hort` and a space) or with <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>, and – in its
"cockpit new tab" variant – shows your cockpit on every new tab: [docs/extension.md](docs/extension.md).

## Desktop app

The desktop app for Windows, macOS and Linux shows your Hort in its own window, finds bookmarks
from any program with <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd>, lives in
the tray, and keeps working when the server is out of reach: it shows your data and sends your
changes once the server answers again. Packages are attached to
each release (macOS signed and notarized; Windows and Linux unsigned for now), and the app can
update itself after asking you; see the user guide, section 12, and the
[code signing policy](docs/code-signing-policy.md).

## On your phone

Hort works on phones and installs as an app (PWA): open it in the browser, then **Settings →
App** (Android, desktop Chrome/Edge) or Safari's Share menu → "Add to Home Screen" (iOS).
On Android, links shared from other apps can go straight to Hort; on iPhone and iPad a Shortcut
adds "Save to Hort" to the Share menu ([docs/ios-shortcut.md](docs/ios-shortcut.md)). Installing
needs HTTPS (see "Behind a reverse proxy") or localhost. **Settings → Read offline** keeps your
pinned and unread articles on the device for reading without a connection.

## Bulk changes

**Select** above any bookmark list lets you tick several bookmarks (Shift+click for a range) and
add, remove or replace tags, move them to a collection, send them to the catalog or the trash
in one go. Every bulk change can be undone from the message that follows (for 30 days via the
API).

## Tags

**Library → Tags** lists all tags as a tree with their counts. Rename a tag everywhere at once,
give it a color, place it below another tag (`tag:dev` then also finds bookmarks tagged with
its child tags), or select several and merge them into one. Merging and deleting can be undone
from the message that follows.

## Archive

Hort keeps a copy of every page you save: the page itself as one file, a reader view and a
screenshot (optionally a PDF) – readable even after the original disappears. **Archive** next
to a bookmark shows them; **Settings → Archive** archives your existing bookmarks, sets which
domains are never archived and shows the space used. Pages that ask not to be archived
(`noarchive`) are skipped. The Docker image includes a headless Chromium for this (about
1.2 GB in total); `ARCHIVE=false` turns archiving off.

## Reading

**Read** next to an archived bookmark opens a calm reader view with your choice of font, size,
line width and colors (light, sepia, dark – saved for all your devices). Hort remembers where
you stopped and marks the bookmark as read when you reach the end. Select text to highlight it
in one of five colors and add notes; **Library → Highlights** collects them all. Articles also
go to e-readers as EPUB – one at a time, a whole collection, or browsed from the e-reader app
itself through Hort's OPDS catalog ([docs/opds.md](docs/opds.md)).

## Dead links

Hort checks your links about once a month in the background (headers only, one request per site
at a time) and marks broken or redirected ones. **Broken links only** in the library filters
lists them; **Settings → Dead links** shows counts and lets you turn checking off. A dead link
with an archived copy offers **Open archived copy**; a redirect offers **Use new address**.
Optionally, dead links without an own copy are looked up at the Wayback Machine (opt-in; only the
address is sent to archive.org).
Pages you choose to **watch** are checked weekly; when their text changes, Hort shows what changed.

## Duplicates

**Library → Duplicates** lists addresses you saved more than once (http/https, `www.`, trailing
slashes and tracking parameters do not matter). Merging keeps one bookmark with all tags,
collections, notes and cockpit places; the other copies go to the trash.

## Sharing

**Share** on a collection or cockpit tab creates a public read-only link, optionally with a
password and an expiry. Visitors need no account and see titles, addresses and descriptions;
notes and tags only if you enable them. Revoke links any time (Settings → Shared links).

## Feeds

Every collection and smart list can have a private **RSS feed** (the 50 newest bookmarks) for your
feed reader; its secret address can be replaced or turned off at any time.

## Search

<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> opens the command palette: actions, collections, cockpit tabs and
bookmarks in one box. Press <kbd>/</kbd> and type. Words match as prefixes, `"phrases"` exactly, `-word` excludes.
Pages you archived are searched too (`archive:only` / `archive:no` to limit that).
Operators: `tag:`, `site:`, `url:`, `in:` (collection), `is:unread|read|pinned|catalog|trashed|archived`,
`source:`, `after:`/`before:` (dates or `30d`). Full syntax: [docs/search.md](docs/search.md).
**Save as smart list** keeps a search in the sidebar with always-current matches.

## Optional AI

Off by default. An administrator can connect a model server – **Ollama** on your own machine
(recommended) or any **OpenAI-compatible** API with your own key – under **Settings → AI**.
Then the search also finds bookmarks by meaning ("automobile" finds your car articles), and every
bookmark offers **Similar**. With a chat model, new bookmarks get **tag suggestions** you accept or
reject; archived pages can be **summarized**, and **Ask** answers questions from your bookmarks
with sources. Nothing is sent anywhere else; `AI_DISABLED=true` removes AI completely. Setup and
privacy: [docs/ai.md](docs/ai.md).

## AI assistants (MCP)

Hort is an MCP server at `/api/mcp`: Claude and other assistants can search your bookmarks, read
archived pages and – with a read-and-write API token – add or tag bookmarks. Setup:
[docs/mcp.md](docs/mcp.md).

## Rediscover and tidy up

Hort counts when you open a bookmark from Hort (only on your server; can be turned off).
**Library → Tidy up** suggests often used links for the cockpit and long unused ones for the
catalog, and proposes merging look-alike tags and removing unused tags and empty collections. **Library → Rediscover** shows due reminders (set a date on any bookmark), what you
saved on this day in earlier years and a few random finds.

## E-mail

Optional: with an SMTP server (Settings → E-mail, admins) Hort mails password reset links
("Forgot your password?") and the daily or weekly digests people choose under Settings →
Notifications. Set `PUBLIC_URL` so the links in mails work.
With an IMAP mailbox (Settings → Save by e-mail), everyone gets a secret address to mail links to.

## Rules

**Library → Rules**: _when_ a bookmark matches a search, _then_ tag it, move it, pin it, put it in the
cockpit, archive it, mark it read or move it to the catalog – on save, daily, or with "Run now" (undoable).
Examples and details: [docs/rules.md](docs/rules.md).

## Your data

Your bookmarks belong to you. **Settings → Export** downloads everything at any time:

- **JSON** – complete backup (bookmarks, tags, collections, cockpit, trash); restore it via
  **Settings → Import** on any Hort instance. Format: [docs/export-format.md](docs/export-format.md).
- **HTML** – Netscape bookmark file for browsers and other services (folders by collections or
  by cockpit tabs and groups).
- **CSV** and **Markdown** – for spreadsheets and notes.
- **Obsidian / Markdown folder** – a ZIP with one note per bookmark (front matter, note, highlights).

Import recognizes the format by content: HTML bookmark files from browsers, Bookmark Ninja and
most other tools, the native exports of Raindrop.io, Pocket, Pinboard, Instapaper, Linkwarden,
Karakeep and Omnivore (CSV, JSON or ZIP – read state, favorites and nested collections are kept),
the data exports of X, Reddit and YouTube (Google Takeout), Hacker News favorites by user name,
and Hort's own JSON export. How to export from each tool: [docs/import.md](docs/import.md).

## Webhooks

**Settings → Webhooks** notifies other services (n8n, Home Assistant, your own script) when
bookmarks are saved, changed or deleted, with a signed JSON request. Test button and delivery log
included. Payload and signature: [docs/webhooks.md](docs/webhooks.md).

## Several users

The first account is the administrator. **Settings → Users** (administrators) creates invite links
(single use, also while registration is closed), changes roles, removes accounts and makes
password reset links – Hort sends no email, so you pass links on yourself.

Share a collection with other accounts in its edit dialog (**Share with people**): viewers read,
editors also add, change and remove bookmarks, admins also manage the people. Shared collections
appear under **Shared with me**; their bookmarks stay with the owner.

## Two-factor sign-in

**Settings → Two-factor sign-in** adds a second step after the password: a 6-digit code from
any authenticator app (TOTP – Aegis, 2FAS, Google Authenticator, password managers). You get ten
one-time recovery codes for when the phone is gone. API tokens keep working without a code.
Locked out completely? The server administrator can turn it off for an account:

```
docker compose exec hort node dist/scripts/reset-two-factor.js you@example.org
```

## API

Hort is API-first: everything the web app does goes through the documented REST API.
The OpenAPI 3.1 spec is served at `/api/openapi.json` and committed as
[`docs/openapi.json`](docs/openapi.json); every instance shows it as a readable reference with
curl examples at **`/api-docs`** (also linked from Settings → API tokens).
Scripts authenticate with API tokens (**Settings → API tokens**): [docs/api.md](docs/api.md).

## Development

Requirements: Node.js 24 LTS and Corepack (bundled with Node).

```sh
corepack enable
pnpm install
pnpm dev            # API on :3000 + web app with hot reload on http://localhost:5173
```

| Command             | Purpose                                                 |
| ------------------- | ------------------------------------------------------- |
| `pnpm dev`          | Server and web app in watch mode                        |
| `pnpm build`        | Type-check/compile all packages and build the web app   |
| `pnpm test`         | Unit and integration tests (Vitest)                     |
| `pnpm test:e2e`     | End-to-end tests (Playwright, builds first)             |
| `pnpm lint`         | ESLint                                                  |
| `pnpm typecheck`    | TypeScript (project references)                         |
| `pnpm format`       | Prettier                                                |
| `pnpm db:generate`  | Create a migration from schema changes                  |
| `pnpm db:migrate`   | Apply migrations to `DATA_DIR`                          |
| `pnpm generate:api` | Regenerate `docs/openapi.json` and the typed API client |

First E2E run: `pnpm exec playwright install chromium`.

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

[GNU Affero General Public License v3.0](LICENSE). If you run a modified version of Hort as
a network service, you must offer its source code to its users.
