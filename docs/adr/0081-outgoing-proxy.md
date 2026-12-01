# 0081 – Outgoing HTTP(S) proxy

- Status: accepted
- Date: 2026-12-01

## Context

Company networks often let servers reach the web only through a proxy. Hort fetches pages
itself (titles, previews, link checks, webhooks, Wayback lookups) and the archiving browser
loads whole pages; without proxy support none of this works there.

## Decision

- The usual variables: `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY` (also lower case). Only
  `http://` proxies (the common case; HTTPS to the target is tunnelled with `CONNECT`, so TLS
  stays end to end). Credentials in the URL become `Proxy-Authorization: Basic`.
- **SSRF protection stays with Hort:** before asking the proxy, Hort resolves the target and
  refuses it if any address is blocked. A name the server cannot resolve at all is left to the
  proxy – strict networks only resolve external names there, and such a name cannot point to
  an address Hort would block. The proxy itself may be in a private network (administrator's
  choice). `localhost` and `NO_PROXY` hosts are reached directly with the normal checks.
- `safeFetch` and the archiving browser's local proxy (ADR 0032) route through it explicitly
  (`CONNECT` for HTTPS, absolute URLs for HTTP). Node's `fetch` (AI server, single sign-on)
  follows the same variables through `NODE_USE_ENV_PROXY=1`, set in the Docker image; Hort's
  own requests use their own agents so Node's proxy does not take over there.
- The proxy in use is logged at start, without credentials.

## Consequences

- No SOCKS proxies and no PAC files.
- Tests use small forward/`CONNECT` proxies (`apps/server/src/fetch/proxy.test.ts`).
