import { z } from 'zod';

/** Calls Hort's own REST API with the caller's token (rights and validation stay the same). */
export type ApiCall = (method: string, path: string, body?: unknown) => Promise<Response>;

export interface ToolResult {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

interface Tool<S extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
  /** Only reads: allowed with read-only tokens. */
  readOnly: boolean;
  run: (args: z.infer<S>, api: ApiCall) => Promise<ToolResult>;
}

/** A tool whose input type is erased: `call` validates the arguments itself. */
export interface McpTool {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  readOnly: boolean;
  /** Invalid arguments throw a ZodError (a protocol error for the caller). */
  call: (args: unknown, api: ApiCall) => Promise<ToolResult>;
}

function defineTool<S extends z.ZodObject>(tool: Tool<S>): McpTool {
  return { ...tool, call: (args, api) => tool.run(tool.input.parse(args ?? {}), api) };
}

const READER_TEXT_MAX = 20_000;

const text = (value: unknown): ToolResult => ({
  content: [
    { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
  ],
});

/** A failed API call as a tool error the model can read (not a protocol error). */
async function failure(response: Response): Promise<ToolResult> {
  const parsed = z
    .object({ error: z.object({ code: z.string(), message: z.string() }) })
    .safeParse(await response.json().catch(() => null));
  const message = parsed.success
    ? `${parsed.data.error.code}: ${parsed.data.error.message}`
    : `HTTP ${String(response.status)}`;
  return { content: [{ type: 'text', text: message }], isError: true };
}

const bookmarkShape = z.looseObject({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  description: z.string(),
  note: z.string(),
  tags: z.array(z.string()),
  collectionPaths: z.array(z.string()),
  status: z.string(),
  readState: z.string(),
  createdAt: z.string(),
});
type BookmarkShape = z.infer<typeof bookmarkShape>;

/** What a model needs of a bookmark, without asset URLs and internal state. */
function compact(bookmark: BookmarkShape, withNote = false) {
  return {
    id: bookmark.id,
    title: bookmark.title,
    url: bookmark.url,
    ...(bookmark.description ? { description: bookmark.description } : {}),
    ...(withNote && bookmark.note ? { note: bookmark.note } : {}),
    tags: bookmark.tags,
    collections: bookmark.collectionPaths,
    status: bookmark.status,
    readState: bookmark.readState,
    savedAt: bookmark.createdAt,
  };
}

/** Plain text of sanitized reader HTML (tags dropped, common entities decoded). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|pre|tr)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

const tagList = z.array(z.string().min(1).max(100)).max(100);

const tools = [
  defineTool({
    name: 'search_bookmarks',
    title: 'Search bookmarks',
    description:
      'Searches the bookmarks (titles, tags, URLs, descriptions, notes and archived page text; by meaning too when semantic search is on). Supports Hort search syntax: "phrases", -exclude, tag:x, site:x, in:"Collection", is:unread, is:catalog, after:2025-01-01, before:30d, opened:30d. Returns the best matches first.',
    input: z.object({
      query: z.string().min(1).max(1000).describe('Words and/or operators, e.g. "rust tag:cli"'),
      limit: z.number().int().min(1).max(50).default(10),
    }),
    readOnly: true,
    run: async ({ query, limit }, api) => {
      const params = new URLSearchParams({ q: query, limit: String(limit) });
      const response = await api('GET', `/bookmarks?${params.toString()}`);
      if (!response.ok) return failure(response);
      const page = z
        .object({ items: z.array(bookmarkShape), total: z.number().nullable() })
        .parse(await response.json());
      return text({ total: page.total, bookmarks: page.items.map((b) => compact(b)) });
    },
  }),
  defineTool({
    name: 'get_bookmark',
    title: 'Get a bookmark',
    description:
      'One bookmark with its note, highlights and (if archived) the text of the saved page, so you can answer questions about its content.',
    input: z.object({
      id: z.string().min(1).max(64),
      includePageText: z.boolean().default(true),
    }),
    readOnly: true,
    run: async ({ id, includePageText }, api) => {
      const path = `/bookmarks/${encodeURIComponent(id)}`;
      const response = await api('GET', path);
      if (!response.ok) return failure(response);
      const bookmark = bookmarkShape.parse(await response.json());
      const highlights = await api('GET', `${path}/highlights`);
      const marks = highlights.ok
        ? z
            .object({ items: z.array(z.object({ text: z.string(), note: z.string() })) })
            .parse(await highlights.json())
            .items.map((h) => (h.note ? { text: h.text, note: h.note } : { text: h.text }))
        : [];
      let pageText: string | undefined;
      if (includePageText) {
        const reader = await api('GET', `${path}/reader`);
        if (reader.ok) {
          const { html } = z.object({ html: z.string() }).parse(await reader.json());
          const plain = htmlToText(html);
          pageText =
            plain.length > READER_TEXT_MAX ? `${plain.slice(0, READER_TEXT_MAX)} […]` : plain;
        }
      }
      return text({
        ...compact(bookmark, true),
        highlights: marks,
        ...(pageText ? { pageText } : {}),
      });
    },
  }),
  defineTool({
    name: 'add_bookmark',
    title: 'Add a bookmark',
    description:
      'Saves a URL. Title and description are filled from the page when left out. Tags are created as needed; `collection` is the name or path ("Work / Tools") of an existing collection. Needs a token with write access.',
    input: z.object({
      url: z.url({ protocol: /^https?$/ }).max(2048),
      title: z.string().max(500).optional(),
      description: z.string().max(2000).optional(),
      note: z.string().max(10_000).optional().describe('Markdown'),
      tags: tagList.optional(),
      collection: z.string().max(500).optional(),
    }),
    readOnly: false,
    run: async ({ collection, ...fields }, api) => {
      let collectionIds: string[] | undefined;
      if (collection) {
        const list = await api('GET', '/collections');
        if (!list.ok) return failure(list);
        const items = z
          .object({
            items: z.array(
              z.object({
                id: z.string(),
                name: z.string(),
                path: z.string(),
                smartQuery: z.string().nullable().optional(),
              }),
            ),
          })
          .parse(await list.json())
          .items.filter((c) => c.smartQuery == null);
        const wanted = collection.trim().toLowerCase();
        const match =
          items.find((c) => c.path.toLowerCase() === wanted) ??
          items.find((c) => c.name.toLowerCase() === wanted);
        if (!match) {
          return {
            content: [{ type: 'text', text: `No collection named "${collection}"` }],
            isError: true,
          };
        }
        collectionIds = [match.id];
      }
      const response = await api('POST', '/bookmarks', {
        ...fields,
        source: 'api',
        ...(collectionIds ? { collectionIds } : {}),
      });
      if (!response.ok) return failure(response);
      return text({ saved: compact(bookmarkShape.parse(await response.json()), true) });
    },
  }),
  defineTool({
    name: 'update_bookmark',
    title: 'Update a bookmark',
    description:
      'Changes title, description, note, tags (replaces them all) or read state of a bookmark. Needs a token with write access.',
    input: z.object({
      id: z.string().min(1).max(64),
      title: z.string().max(500).optional(),
      description: z.string().max(2000).optional(),
      note: z.string().max(100_000).optional(),
      tags: tagList.optional(),
      readState: z.enum(['unread', 'reading', 'read']).optional(),
    }),
    readOnly: false,
    run: async ({ id, ...changes }, api) => {
      if (Object.keys(changes).length === 0) {
        return { content: [{ type: 'text', text: 'Nothing to change' }], isError: true };
      }
      const response = await api('PATCH', `/bookmarks/${encodeURIComponent(id)}`, changes);
      if (!response.ok) return failure(response);
      return text({ updated: compact(bookmarkShape.parse(await response.json()), true) });
    },
  }),
  defineTool({
    name: 'list_tags',
    title: 'List tags',
    description: 'All tag names with how many bookmarks have them, most used first.',
    input: z.object({}),
    readOnly: true,
    run: async (_args, api) => {
      const response = await api('GET', '/tags?limit=500');
      if (!response.ok) return failure(response);
      const { items } = z
        .object({
          items: z.array(z.looseObject({ name: z.string(), count: z.number().optional() })),
        })
        .parse(await response.json());
      return text(items.map((tag) => ({ name: tag.name, bookmarks: tag.count ?? null })));
    },
  }),
  defineTool({
    name: 'list_collections',
    title: 'List collections',
    description: 'All collections as paths ("Work / Tools") with their bookmark counts.',
    input: z.object({}),
    readOnly: true,
    run: async (_args, api) => {
      const response = await api('GET', '/collections');
      if (!response.ok) return failure(response);
      const { items } = z
        .object({
          items: z.array(
            z.object({
              path: z.string(),
              bookmarkCount: z.number(),
              smartQuery: z.string().nullable().optional(),
            }),
          ),
        })
        .parse(await response.json());
      return text(
        items.map((c) => ({
          path: c.path,
          bookmarks: c.bookmarkCount,
          ...(c.smartQuery ? { smartList: c.smartQuery } : {}),
        })),
      );
    },
  }),
];

export const MCP_TOOLS: readonly McpTool[] = tools;

/** The `tools/list` entries (JSON Schema of the inputs from the Zod schemas). */
export function toolDescriptions() {
  return MCP_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: z.toJSONSchema(tool.input, { io: 'input' }),
    annotations: { readOnlyHint: tool.readOnly, openWorldHint: false },
  }));
}
