# 0107 – Downloads in the desktop app are saved by the app

- Status: accepted
- Date: 2026-12-27

## Context

The desktop app (ADR 0083) shows the web app from its own `hort://` protocol and passes `/api` on
to the server. Downloads were plain `<a download>` links (export, backups, reader e-book) or blob
links (collection e-book, recovery codes), handed to the web view's download handler. On macOS
nothing happened: WebKit starts a download in its network process, which does not know the app's
custom protocol, so the download failed without a message – a JSON backup could not be made from
the Mac app (reported with 1.16.1).

## Decision

- The app saves downloads itself: `download_api(path)` fetches `GET /api/…` with the app's
  session, streams it into the Downloads folder (name from `Content-Disposition`, made safe, a
  free name if taken) and returns the path plus the server's `x-hort-*` headers. `save_file`
  writes bytes the page made itself; `reveal_download` shows a saved file in the Finder
  (Explorer, file manager), only inside the Downloads folder.
- In the app, the web app catches clicks on `<a download>` links to `/api/…` and asks the app
  instead; a message names the saved file and offers to show it. Browsers are unchanged.
- The same route on every computer, so Windows and Linux get the same message, though their web
  views could download on their own.
- Uploads the other way round: WebKit hands a streamed request body (a copied `Request`,
  `FormData` with a file) to the app's protocol empty, so imports reached the server without
  their file. In the app, `fetch` sends every body of an `/api` request as finished bytes
  (`bufferedFetch`); multipart content and boundary stay as they are.

## Consequences

- Downloads in the app no longer fail silently; failures show a translated message.
- A new download in the web app works in the app when it is an `<a download>` link to `/api/…`;
  blob downloads need `desktop.saveFile`.
- The iPhone app has no Downloads folder and reports that the download failed; a share sheet is
  left for later.
