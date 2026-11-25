# REST API

Everything the web app does goes through the REST API. The OpenAPI 3.1 spec is served at
`/api/openapi.json` and committed as [`openapi.json`](openapi.json).

## Authentication

- **Session cookie** – what the web app uses (sign in with `POST /api/auth/login`).
- **API token** – for scripts, the browser extension and integrations. Create one under
  **Settings → API tokens** (or `POST /api/tokens` while signed in) and send it as a header:

```
curl -H "Authorization: Bearer hort_…" https://hort.example.org/api/bookmarks
```

| Scope   | Allows                                                                |
| ------- | --------------------------------------------------------------------- |
| `read`  | `GET` requests (list, search, export, lookup, …)                      |
| `write` | Everything except account and token management (`/auth/*`, `/tokens`) |

`GET /api/auth/me` works with any token, to check which account it belongs to. Tokens are shown
once, stored only as a hash, can expire, and stop working immediately when revoked. See
[ADR 0022](adr/0022-api-tokens.md).

## Examples

```
# Is this URL already saved? (normalized comparison, no page fetch)
curl -H "Authorization: Bearer $TOKEN" \
  "https://hort.example.org/api/bookmarks/lookup?url=https%3A%2F%2Fexample.org%2F"

# Save a bookmark with tags into the catalog
curl -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"url":"https://example.org/","tags":["docs"],"status":"catalog","source":"api"}' \
  https://hort.example.org/api/bookmarks
```
