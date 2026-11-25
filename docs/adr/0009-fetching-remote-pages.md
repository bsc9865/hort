# 0009 – Fetching remote pages safely (SSRF protection)

- Status: accepted
- Date: 2026-11-25

## Context

Hort fetches user-supplied URLs server-side (link previews, favicons, preview images; later
archiving and link checks). Without protection, a user could make the server request internal
services (`http://localhost:…`, `http://169.254.169.254/` cloud metadata, the home router) –
server-side request forgery. Hostnames can also resolve differently between a check and the
connection (DNS rebinding).

## Decision

`apps/server/src/fetch/safe-fetch.ts`, built on `node:http`/`node:https` (no dependency):

- Only `http:` and `https:`; credentials and fragments are not sent.
- **Address check at connect time:** a custom `lookup` resolves the hostname and refuses the
  connection if _any_ resolved address is blocked; literal IPs are checked before connecting.
  The check repeats for every redirect hop, so there is no window for DNS rebinding.
- **Blocked ranges** (`fetch/ip.ts`, Node's `BlockList`): loopback, RFC 1918, link-local
  (incl. 169.254.169.254), CGNAT, multicast, reserved/documentation ranges, IPv6 ULA,
  link-local, Teredo, 6to4; IPv4 embedded in IPv4-mapped and NAT64 addresses is checked as IPv4.
- **Limits:** 8 s overall timeout, 5 redirects, size limits on the _decompressed_ body
  (HTML 2 MB, favicon 256 KB, preview image 2 MB) – stops decompression bombs.
- **`ALLOW_PRIVATE_NETWORKS=true`** lets admins fetch pages in their own network (home lab).
- Metadata extraction uses `htmlparser2` (Open Graph → Twitter → `<title>`/`description`;
  icons ranked by size, `/favicon.ico` as fallback; charset from header, `<meta>` or UTF-8).
- Errors map to `URL_NOT_ALLOWED` (blocked) and `FETCH_FAILED` (network, timeout, HTTP status,
  too large).

## Consequences

- Pages in private networks need the opt-in setting.
- robots.txt is not consulted for single-page previews requested by the user; archiving
  (phase 2) will respect the user's robots/opt-out settings as required by CLAUDE.md.
