# Hort administrator guide

This guide is for the person who installs and runs a Hort server – for themselves, a family or a
team. Using Hort is covered in the [user guide](user-guide.md).

---

## Contents

1. [What you need](#1-what-you-need)
2. [Installation](#2-installation)
3. [HTTPS and your own domain](#3-https-and-your-own-domain)
4. [Configuration reference](#4-configuration-reference)
5. [Users and access](#5-users-and-access)
6. [E-mail: password reset, digests, save by e-mail](#6-e-mail-password-reset-digests-save-by-e-mail)
7. [Archiving and fetching pages](#7-archiving-and-fetching-pages)
8. [AI (optional)](#8-ai-optional)
9. [Backups and restore](#9-backups-and-restore)
10. [Updates](#10-updates)
11. [Integrations](#11-integrations)
12. [Security checklist](#12-security-checklist)
13. [Monitoring and troubleshooting](#13-monitoring-and-troubleshooting)

---

## 1. What you need

- A computer that runs **Docker with Compose**: a Linux server or VPS, a NAS (Synology, QNAP,
  Unraid …), a Raspberry Pi 4/5 (64-bit) or any desktop. The image is built for amd64 and arm64.
- **Memory**: about 150 MB for Hort itself; archiving starts a headless browser for a few
  seconds per page (plan 1 GB RAM in total; 2 GB if several people save a lot at once).
- **Disk**: without archiving the database stays small (a few MB per thousand bookmarks). With
  archiving, plan roughly 1–3 MB per page (copy, screenshot, searchable text); uploads count
  fully. These are rough values – check `docker system df -v` after a few weeks.
- No other services: the database (SQLite), search, job queue and archiver are built in. E-mail
  and AI are optional and use servers you already have.

---

## 2. Installation

### With Docker Compose

```sh
git clone https://github.com/bsc9865/hort.git
cd hort
docker compose up -d
```

Open `http://<server>:3000` and create the first account – **it becomes the administrator**.
Registration closes automatically afterwards; further people join with invite links (see
[section 5](#5-users-and-access)).

From the first release on, a ready-made image exists: in `docker-compose.yml` replace
`build: .` with `image: ghcr.io/bsc9865/hort:1` (stays on version 1.x) and start with
`docker compose up -d`.

### Synology NAS

Tested setup: DSM 7.2 with **Container Manager**, home network plus VPN. A ready file:
[`docker/synology/docker-compose.yml`](../docker/synology/docker-compose.yml).

1. In **File Station**, create the folder `/volume1/docker/hort/data`.
2. Make it writable for the container user (uid 1000) once: **Control Panel → Task Scheduler →
   Create → Triggered task → User-defined script**, user `root`, with
   `chown -R 1000:1000 /volume1/docker/hort/data`; save and **Run** it once.
3. **Container Manager → Project → Create**: name `hort`, path `/volume1/docker/hort`, source
   "Create docker-compose.yml", paste the file, finish. Open `http://<NAS-IP>:3000` and create
   the first account.
4. Updates: **Container Manager → Image** → `ghcr.io/bsc9865/hort` → **Update** (or pull the
   tag `1` again in **Registry**), then **Project → hort → Action → Build** to restart with it.
   Your data stays in the folder; migrations run on start.

Backups: turn on **Settings → Administration → Automatic backups** in Hort (folder `/data/backups`, i.e.
`/volume1/docker/hort/data/backups`) and include `/volume1/docker/hort` in **Hyper Backup**. The
backup ZIPs are consistent even while Hort runs. With the usual 2 GB of memory the file limits
Hort to 1 GB; that is enough including archiving.

### HTTPS on the Synology (home network and VPN)

Without HTTPS, Hort works but cannot be installed as an app or keep articles offline. A real
certificate for the home network, without opening any port and without a domain of your own:
[`docker/synology/docker-compose.https.yml`](../docker/synology/docker-compose.https.yml).

1. **Fixed address for the NAS** – FRITZ!Box: **Home Network → Network → (the NAS) → Edit →
   Always assign this network device the same IPv4 address**.
2. **A free name at [deSEC](https://desec.io)** (non-profit DNS host in Berlin): register,
   create a dynDNS domain such as `yourname.dedyn.io`, add a record: subname `hort`, type `A`,
   value = the NAS's address (e.g. `192.168.178.20`). Create an **API token**.
3. **FRITZ!Box exception** – the FRITZ!Box blocks public names that point into the home network
   (DNS rebind protection): **Home Network → Network → Network Settings → DNS rebind
   protection**, add `hort.yourname.dedyn.io`. Check on a computer: `nslookup
hort.yourname.dedyn.io` shows the NAS address.
4. Folders `/volume1/docker/hort/data` and `/volume1/docker/hort/caddy`; the `chown` task for
   `data` as above.
5. In the file, replace `hort.yourname.dedyn.io` (twice) and the token, then create the project
   as above. The first start builds the small Caddy web server (a few minutes); it then gets
   the certificate through deSEC and renews it itself.
6. Open `https://hort.yourname.dedyn.io:8443` (DSM's own web server keeps port 443).

On the go through the FRITZ!Box VPN the same address works, because VPN devices ask the
FRITZ!Box for names. The name and the private address are public (DNS, certificate logs);
neither gives access to anything – Hort stays reachable only at home and through the VPN.

### Where your data lives

Everything is in one Docker volume, `hort-data`, mounted at `/data`:

| Path            | Content                                        |
| --------------- | ---------------------------------------------- |
| `/data/hort.db` | the database (all users, bookmarks, settings)  |
| `/data/archive` | archived page copies, screenshots, PDFs        |
| `/data/assets`  | cached favicons and preview images             |
| `/data/uploads` | uploaded files (images, PDFs, other files)     |
| `/data/backups` | automatic backups, if the local folder is used |

The container runs as an unprivileged user with a read-only file system; it writes only to
`/data` and `/tmp`.

---

## 3. HTTPS and your own domain

For use outside your home network (and for installing Hort as an app on phones) Hort needs
HTTPS. Put a reverse proxy in front that handles certificates, forward to port 3000 and set:

```sh
PUBLIC_URL=https://hort.example.org
TRUST_PROXY=true   # only if the proxy sets X-Forwarded-* headers
```

Put these in a `.env` file next to `docker-compose.yml`, then `docker compose up -d`.

**Caddy** (automatic Let's Encrypt certificates):

```
hort.example.org {
  reverse_proxy localhost:3000
}
```

**nginx** (excerpt):

```nginx
server {
  server_name hort.example.org;
  client_max_body_size 30m;   # uploads (25 MB by default) plus overhead
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Traefik and others work the same way. Only reachable at home? A VPN such as WireGuard or
Tailscale avoids opening Hort to the internet at all.

### On a rented server (VPS)

Any small Linux server with Docker works (2 vCPU and 2–4 GB RAM are plenty for a few people,
with archiving). [`docker/server/docker-compose.yml`](../docker/server/docker-compose.yml)
runs Hort behind Caddy, which gets the Let's Encrypt certificate on its own and renews it:

1. At your domain provider, create an **A record** (and **AAAA** if the server has IPv6), e.g.
   `hort` → the server's IP address.
2. On the server: install Docker, open ports 22, 80 and 443 in the firewall.
3. Start Hort:

```sh
mkdir -p ~/hort && cd ~/hort
curl -fsSLO https://raw.githubusercontent.com/bsc9865/hort/main/docker/server/docker-compose.yml
echo "HORT_DOMAIN=hort.example.org" > .env
docker compose up -d
```

Open `https://hort.example.org` and create the first account – it becomes the administrator,
so do this right after the start. Updates: `docker compose pull && docker compose up -d`.

---

## 4. Configuration reference

All settings are environment variables (in `docker-compose.yml` or `.env`). Most settings that
concern people – e-mail, AI, backups, registration – are made in the web app instead.

| Variable                     | Default            | Purpose                                                                                                                                                                                                     |
| ---------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HORT_PORT`                  | `3000`             | Port on the host.                                                                                                                                                                                           |
| `PUBLIC_URL`                 | –                  | Public address, e.g. `https://hort.example.org`. Needed for secure cookies and links in mails.                                                                                                              |
| `TRUST_PROXY`                | `false`            | Trust `X-Forwarded-*` from your reverse proxy (client IPs for rate limits, HTTPS detection).                                                                                                                |
| `TZ`                         | `UTC`              | Time zone for scheduled backups and digests, e.g. `Europe/Berlin`.                                                                                                                                          |
| `ARCHIVE`                    | `true`             | Archive pages with the bundled headless Chromium. `false` turns archiving off.                                                                                                                              |
| `LINK_CHECK`                 | `true`             | Check saved links for dead pages in the background.                                                                                                                                                         |
| `ALLOW_PRIVATE_NETWORKS`     | `false`            | Allow fetching pages in private networks (home-lab wiki, NAS). Off protects against SSRF.                                                                                                                   |
| `AI_DISABLED`                | `false`            | `true` removes all AI features and their interface for good.                                                                                                                                                |
| `UPLOAD_MAX_MB`              | `25`               | Largest file upload in MB.                                                                                                                                                                                  |
| `HTTPS_PROXY` / `HTTP_PROXY` | –                  | Outgoing proxy, e.g. `http://proxy.example.org:3128` (credentials as `http://user:pass@…`). Used for page fetching, archiving, link checks, webhooks and – through Node – the AI server and single sign-on. |
| `NO_PROXY`                   | –                  | Hosts reached directly, comma-separated: names, `.domain` suffixes, IPs (e.g. `.example.org,10.0.0.5`).                                                                                                     |
| `WAYBACK_API_URL`            | archive.org        | Wayback Machine lookup endpoint (only used if people opt in).                                                                                                                                               |
| `WAYBACK_SAVE_URL`           | web.archive.org    | Wayback Machine "Save Page Now" (only used if people opt in).                                                                                                                                               |
| `DATA_DIR`                   | `/data`            | Data directory inside the container.                                                                                                                                                                        |
| `PORT` / `HOST`              | `3000` / `0.0.0.0` | Port and bind address inside the container.                                                                                                                                                                 |

---

## 5. Users and access

**Settings → Administration → Users** (administrators only):

- **Registration**: open ("anyone who knows the address can register") or closed. Closed is the
  default after the first account.
- **Invite links**: choose the role (user or admin) and how many days the link is valid. Each
  link works once and also while registration is closed. Copy it right away – it is shown only
  once – and send it to the person.
- **Roles**: users manage their own data; admins additionally manage users and the
  instance-wide settings (e-mail, AI, backups, mailbox).
- **Password reset link**: for someone who forgot their password (single use, time-limited).
  With e-mail set up, people can also use "Forgot your password?" themselves.
- **Delete** an account with all its data (cannot be undone).

Every account is separate: libraries are private unless people share collections with each
other.

### Single sign-on (OpenID Connect)

People can sign in with their company account – Microsoft Entra ID, Keycloak, Authentik, Google
Workspace or any other OpenID Connect provider.

1. At the provider, register an app ("web" / confidential client) with the redirect address
   Hort shows under **Settings → Administration → Single sign-on (OpenID Connect)**, e.g.
   `https://hort.example.org/api/auth/oidc/callback`. Allow the scopes `openid email profile`.
2. In Hort, enter the **issuer URL**, **client ID** and **client secret** (leave the secret empty
   for a public client – Hort always uses PKCE), a **button text** such as "Company account",
   turn single sign-on on, save and **Test connection**.

   | Provider        | Issuer URL                                           |
   | --------------- | ---------------------------------------------------- |
   | Microsoft Entra | `https://login.microsoftonline.com/<tenant ID>/v2.0` |
   | Keycloak        | `https://sso.example.org/realms/<realm>`             |
   | Authentik       | `https://auth.example.org/application/o/<app slug>/` |
   | Google          | `https://accounts.google.com`                        |

**Who gets in:** single sign-on creates no accounts on its own. It signs in people who already
have a Hort account with the same (verified) e-mail address, and people who open an **invite
link** and choose the sign-in button there – that creates their account. From then on the
account is linked to the person's identity at the provider, so a changed e-mail address does not
matter. Remove people who leave in Hort (**Settings → Administration → Users**) as well.

**Single sign-on only:** with this switch, passwords, registration and "Forgot your password?"
remain for administrators only – their emergency access if the provider fails. Sign-ins through
the provider skip Hort's own two-factor step; use your provider's multi-factor sign-in instead.

The provider may be inside your network and use plain `http` (both are allowed for this
address only). Microsoft Entra sends no `email_verified` claim; Hort accepts the `email` claim
then, so make sure people cannot set their own e-mail address in your directory.

### Public links and feeds

People can share collections and cockpit tabs by **public link** and publish **RSS feeds** – both
reachable without signing in. **Settings → Administration → Public links and feeds** turns either off for the
whole server, e.g. when Hort holds internal information. Existing links and feeds then answer
"not found" but are kept; switched back on, they work again. Inside a LAN or VPN, "public"
still only means everyone who can reach the server.

### Two-factor sign-in

People turn it on themselves (**Settings → Security & API → Two-factor sign-in**). If someone lost both phone and
recovery codes, turn it off for their account:

```sh
docker compose exec hort node dist/scripts/reset-two-factor.js person@example.org
```

---

## 6. E-mail: password reset, digests, save by e-mail

All optional.

### Sending (SMTP)

**Settings → Administration → E-mail (for everyone on this instance)**: SMTP server, port, encryption, user name,
password and sender (e.g. `Hort <hort@example.org>`), then **Send me a test mail**. This enables
"Forgot your password?" and the daily or weekly digests people choose under **Settings →
Notifications**. Set `PUBLIC_URL`, otherwise links in mails cannot point to your server.

### Saving by e-mail (IMAP)

**Settings → Administration → Save by e-mail (mailbox)**: a mailbox Hort checks every few minutes – IMAP server,
TLS, user name, password, folder and the **mailbox address** without "+" (e.g.
`hort@example.org`). Each person then gets a secret address like `hort+3f9c…@example.org`
under **Settings → Notifications → Save by e-mail**; links in mails sent to it are saved to their library.
Your mail provider must deliver "plus addresses" to the mailbox (most do). Use a mailbox only
for Hort: processed mails are marked as read.

---

## 7. Archiving and fetching pages

- The image contains a headless Chromium; it only runs while a page is archived. `ARCHIVE=false`
  turns archiving off (people then keep links without copies).
- Each person decides in **Settings → Bookmarks → Archive** whether new bookmarks are archived, whether a
  PDF is made, and which domains are never archived; pages asking not to be archived
  (`noarchive`) can be skipped.
- Hort fetches titles, icons and pages **on the server**, never from people's browsers. For
  safety it refuses addresses in private networks; set `ALLOW_PRIVATE_NETWORKS=true` if people
  save intranet pages.
- Requests have timeouts and size limits; the dead link checker spreads its work over time.
- **Wayback Machine**: people can opt in to look up dead links there; nothing is sent to
  archive.org otherwise.

---

## 8. AI (optional)

AI is off until you switch it on, and every feature only makes suggestions. Recommended: a
local model server such as [Ollama](https://ollama.com) next to Hort, so no data leaves your
server. Any OpenAI-compatible service works with your own key.

1. Run Ollama (e.g. as a second service in `docker-compose.yml`) and pull the models, e.g.
   `nomic-embed-text` for search and a small chat model for tags and summaries.
2. **Settings → Administration → AI (for everyone on this instance)**: provider, address (e.g.
   `http://ollama:11434`), API key if needed, models → **Test connection** → **Switch AI on**.
3. People can turn single features off for themselves.

`AI_DISABLED=true` removes all AI permanently. Details: [AI guide](ai.md).

---

## 9. Backups and restore

### Automatic backups

**Settings → Administration → Automatic backups**: daily or weekly at a chosen time (server time zone `TZ`),
keep the last N, destination:

- a **folder** in the container (default: `/data/backups` – inside the same volume, so also copy
  it elsewhere),
- **WebDAV** (Nextcloud, NAS),
- **S3-compatible** storage (AWS, MinIO, Garage, Backblaze …).

Each backup is one ZIP with a consistent copy of the database, one JSON export per user and the
uploaded files. **Archived pages and cached images are not included** (they can be large) – for
those, back up the whole volume (below) from time to time, or let people archive again.

### Personal backups

Besides the server backup, everyone can have their own JSON export put into a WebDAV folder of
theirs (**Settings → Import & export → Automatic backup**). Their password is stored in the
database like the backup secrets above and never shown again. Addresses in private networks are
refused unless `ALLOW_PRIVATE_NETWORKS=true`. To forbid personal backups, untick **People may set
up their own backups** under **Settings → Administration → Personal backups**; the settings
people made are kept.

### Backing up the whole volume

```sh
docker compose stop hort
docker run --rm -v hort_hort-data:/data -v "$PWD":/backup debian:trixie-slim \
  tar czf /backup/hort-data-$(date +%F).tar.gz -C /data .
docker compose start hort
```

(The volume name is `<folder>_hort-data`; `docker volume ls` shows it.)

### Restore

- **Whole server from a backup ZIP**: stop Hort, put `hort.db` from the ZIP into the volume
  (delete `hort.db-wal` and `hort.db-shm` there), copy the ZIP's `uploads` folder to
  `/data/uploads`, start Hort. Step by step: [backup guide](backup.md).
- **Whole server from a volume archive**: stop Hort, unpack the archive into an empty volume,
  start Hort.
- **One person**: they sign in (on any Hort server) and import `exports/<email>.json` under
  **Settings → Import & export → Import**. Uploaded files are only linked again when the account already has them
  (a security measure); copy them back with a whole-server restore if needed.

Test a restore once on a second machine – a backup that was never restored is a hope, not a
backup.

---

## 10. Updates

Database migrations run automatically on start; your data stays in the volume.

With the ready-made image:

```sh
docker compose pull && docker compose up -d
```

When building from source:

```sh
git pull && docker compose up -d --build
```

Read the [changelog](../CHANGELOG.md) before a new major version (2.0, 3.0 …). Make a backup
before updating; going back to an older version after a migration is not supported.

---

## 11. Integrations

- **API**: everything the web app does is available as a REST API with an OpenAPI reference at
  `/api-docs` on your server. People create **API tokens** (read or write) in their settings.
  See [API guide](api.md).
- **Webhooks**: per person, for bookmark created/updated/deleted ([webhooks](webhooks.md)).
- **MCP**: AI assistants (Claude, ChatGPT and others) can search and add bookmarks with a token
  ([MCP guide](mcp.md)).
- **Floccus**: browser bookmark sync across browsers via Hort's WebDAV endpoint `/dav/`
  ([Floccus guide](floccus.md)).
- **OPDS**: e-reader apps browse each person's articles and download them as e-books from
  `/opds/`, signed in with an API token ([OPDS guide](opds.md)). Like `/dav/`, it must reach Hort
  through your reverse proxy.
- **RSS** feeds of collections and **public share links**.
- **Browser extension** for Chrome, Edge and Firefox ([extension guide](extension.md)).

### Desktop app

The desktop app (Windows, macOS, Linux) is the web app in its own window with a global
quick-find hotkey and a tray icon; it talks to your server like a browser and needs nothing
on the server side.

- **Packages**: each GitHub release carries `Hort_<version>_universal.dmg` (macOS, Apple
  silicon and Intel), an `.msi` and a setup `.exe` (Windows) and an `.AppImage` and `.deb`
  (Linux). Pass them on to your people, or build them yourself with Rust installed:

  ```sh
  pnpm install && pnpm --filter @hort/desktop exec tauri build
  ```

- **Signing**: the macOS package is signed with a Developer ID and notarized by Apple when
  the release was built with the Apple secrets ([releasing](releasing.md)). The Windows and
  Linux packages are not signed yet; Windows warns on the first start (see the user guide). A
  Mac build without the secrets is only signed ad hoc – if macOS then says the app is damaged,
  remove the download mark once:

  ```sh
  xattr -dr com.apple.quarantine /Applications/Hort.app
  ```

- **Network**: the app needs the same address people use in the browser, reachable from
  their computer (home network or VPN). A certificate must be trusted by the operating
  system – a Let's Encrypt certificate is; a self-signed one has to be added to the system's
  certificate store. The system proxy settings are used.
- **Sign-in through the browser** uses the page `/connect-app`: the browser hands a one-time
  code to the app on `127.0.0.1` (only on the same computer, no firewall change needed). It
  works with passwords, two-factor sign-in and single sign-on. Each app gets its own session,
  which ends when the person signs out in the app.
- **Stored on the computer**: the server address, the session and a copy of the loaded data
  in the user's application folders (macOS: `~/Library/Application Support/app.hort.desktop`
  and `~/Library/Caches/app.hort.desktop`).
- **Updates** ([ADR 0085](adr/0085-desktop-auto-update.md)): the app asks each person once
  whether it may look for new versions; with yes it reads the release manifest on GitHub once a
  day (from version 1.2.0 on). Updates are signed with the project's own key and installed only
  after a click. Computers without internet access simply find no update; you can still hand
  out the packages yourself.

---

## 12. Security checklist

- [ ] Run Hort behind HTTPS (`PUBLIC_URL` set) or only inside a VPN.
- [ ] Keep registration closed; invite people with links – or use single sign-on.
- [ ] Ask admins to turn on two-factor sign-in.
- [ ] Set up automatic backups to a second place (WebDAV or S3), and test a restore.
- [ ] Keep `ALLOW_PRIVATE_NETWORKS=false` unless people need intranet pages.
- [ ] Update regularly (`docker compose pull && docker compose up -d`).
- [ ] Use a dedicated mailbox for "save by e-mail".
- [ ] Decide whether public links and feeds are allowed (**Settings → Administration → Public links and feeds**).

Built in: passwords hashed with Argon2id, rate limits on sign-in, password reset and public
links, scoped and revocable API tokens, a strict Content Security Policy, request size limits,
protection against server-side request forgery, no third-party requests from browsers, no
telemetry. Report security issues as described in [SECURITY.md](../SECURITY.md).

---

## 13. Monitoring and troubleshooting

- **Health**: `GET /api/health` returns `{"status":"ok","version":"…"}`; the container has a
  built-in health check (`docker compose ps` shows "healthy").
- **Logs**: `docker compose logs -f hort` (JSON lines; failed background jobs are logged with
  their type).

| Problem                                         | Likely cause and fix                                                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Signing in fails behind a proxy                 | `PUBLIC_URL` does not match the address in the browser, or `TRUST_PROXY` is missing.                           |
| "Install app" is missing                        | The page is not served over HTTPS (localhost is the exception).                                                |
| Pages are not archived                          | `ARCHIVE=false`, the site blocks automated browsers, or too little memory; see the logs.                       |
| Intranet pages show "address not allowed"       | Set `ALLOW_PRIVATE_NETWORKS=true`.                                                                             |
| No mails arrive                                 | Check **Send me a test mail**; SMTP port/encryption; sender address allowed by your provider.                  |
| Save by e-mail does nothing                     | Mailbox settings, plus addresses not delivered by the provider, or mails sent to the wrong secret address.     |
| Uploads fail with "too large"                   | `UPLOAD_MAX_MB`, and `client_max_body_size` in nginx.                                                          |
| Pages are not fetched behind a company firewall | Set `HTTPS_PROXY` / `HTTP_PROXY` (and `NO_PROXY` for internal hosts); the log shows "Outgoing proxy" at start. |
| AI test fails                                   | The address must be reachable from the Hort container (e.g. `http://ollama:11434` in the same compose file).   |
