# Hort as an MCP server

Hort speaks the [Model Context Protocol](https://modelcontextprotocol.io), so AI assistants
(Claude Desktop, Claude Code, and other MCP clients) can work with your bookmarks.

- **Address:** `https://<your-hort>/api/mcp` (Streamable HTTP transport, JSON answers).
- **Authentication:** an API token from Settings → API tokens, sent as
  `Authorization: Bearer hort_…`. A _read only_ token offers only the reading tools.

## Tools

| Tool               | What it does                                                                                   | Token        |
| ------------------ | ---------------------------------------------------------------------------------------------- | ------------ |
| `search_bookmarks` | Search with the full [search syntax](search.md) (by meaning too, if AI is set up)              | read         |
| `get_bookmark`     | One bookmark with note, highlights and the text of the archived page (up to 20,000 characters) | read         |
| `list_tags`        | Tag names, most used first                                                                     | read         |
| `list_collections` | Collection paths with bookmark counts                                                          | read         |
| `add_bookmark`     | Save a URL with title, description, note, tags and a collection (by name or path)              | read & write |
| `update_bookmark`  | Change title, description, note, tags or read state                                            | read & write |

Every tool call is an ordinary API request with your token: the same permissions, limits and
validation apply, and nothing leaves your server except the answers to your assistant.

## Setup examples

Claude Code:

```sh
claude mcp add --transport http hort https://hort.example.org/api/mcp \
  --header "Authorization: Bearer hort_…"
```

Clients configured with JSON (e.g. Claude Desktop through a remote MCP connector, or any client
that supports HTTP servers):

```json
{
  "mcpServers": {
    "hort": {
      "type": "http",
      "url": "https://hort.example.org/api/mcp",
      "headers": { "Authorization": "Bearer hort_…" }
    }
  }
}
```

Use a read-only token if the assistant should only look things up.
