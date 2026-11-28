# 0053 – MCP server

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 3: an MCP server so AI assistants can search and add bookmarks, token-scoped.

## Decision

- **No SDK, no new dependency.** `POST /api/mcp` implements the Streamable HTTP transport with
  plain JSON answers (allowed by the spec; no SSE stream, `GET` answers 405): `initialize`
  (versions 2025-06-18, 2025-03-26, 2024-11-05; unknown requests get the newest), `ping`,
  `tools/list`, `tools/call`; notifications get 202; batches are answered for older clients.
- **API tokens only.** A cookie session is rejected (assistants are no browsers, and this keeps
  CSRF out of the picture). `read` tokens may POST to `/mcp` (`tokenAllows`), but see and call
  only the reading tools.
- **Tools re-enter the REST API** (`app.request('/api/…')`) with the caller's token. Scopes,
  validation, rate limits and the user scoping stay exactly those of the API, and the MCP layer
  holds no data access of its own.
- **Tools:** `search_bookmarks`, `get_bookmark` (with highlights and up to 20,000 characters of
  the archived reader text as plain text), `list_tags`, `list_collections`, `add_bookmark`
  (collection by name or path), `update_bookmark`. Answers are compact JSON (no asset URLs or
  internal state). API errors become tool results with `isError`, so the model can react;
  invalid arguments are JSON-RPC errors (-32602).
- The settings page explains the address and shows a Claude Code example; docs/mcp.md has the
  details.

## Consequences

- Not in the OpenAPI document (JSON-RPC, not REST); documented in docs/mcp.md.
