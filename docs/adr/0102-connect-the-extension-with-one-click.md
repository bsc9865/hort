# 0102 – Connecting the browser extension with one click

Status: accepted (2026-12-13)

## Context

The extension needed an API token: create it in Hort's settings, copy it, paste it into the
extension. That is the step where most people stall. The desktop and iPhone apps already sign in
through the browser with a one-time code and PKCE (ADR 0083, 0087).

## Decision

- **Same grant, new way back.** The extension's options page makes up a PKCE verifier and a state
  (32 random bytes each), stores them with the server address in the extension's local storage
  and opens `/connect-app?callback=extension&challenge=…&state=…&name=Browser extension (Chrome)`.
  The signed-in user confirms (the page names the extension and says it gets its own token).
- **The code comes back on the server's own page**, `/extension-connected#code=…&state=…`, in the
  fragment, so it never reaches a server or proxy log. Extension pages have per-browser origins
  (Firefox even per install), so a redirect into the extension is not portable; a page on the
  server is. The extension's background worker watches tab updates; it sees addresses only of
  hosts it has access to – the user's server – and accepts only that origin, that path and the
  state it made up, within ten minutes.
- **The code buys an API token, not a session**: `POST /auth/app-grants/token` with code and
  verifier returns a new token with scope `write`, named after the grant, listed and revocable
  under Settings → API tokens. Grants remember their purpose: an app code never yields a token
  and an extension code never a session.
- **No CSRF check on that exchange.** It neither reads nor sets cookies; its credentials are the
  one-time code and the verifier, which never left the extension. The extension's requests carry
  its own `Origin`, which the cross-origin check would refuse.
- Pasting a token stays available ("Or connect with an API token"), for browsers or setups where
  the tab watching does not work.

## Consequences

- Another extension with access to the server's host could read the code from the address, but
  without the verifier it cannot exchange it; the code is spent on first use and lives five
  minutes.
- A crafted confirmation link (someone else's challenge) gains its author nothing: after the
  confirmation the code lands in the confirming user's own tab, on their own server, in the
  fragment of a page that loads nothing from elsewhere; the page also warns to confirm only a
  connection one just started.
- Codes are kept in memory like the app grants: a server restart during the confirmation means
  starting again.
- No migration, no new permission: the extension already asks for access to exactly the server's
  host.
