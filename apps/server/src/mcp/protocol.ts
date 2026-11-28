import { z, ZodError } from 'zod';
import { MCP_TOOLS, toolDescriptions, type ApiCall } from './tools.js';

/** Protocol versions this server speaks, newest first (ADR 0053). */
export const MCP_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

const requestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});

type JsonRpcId = string | number | null;
export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: JsonRpcId; result: unknown }
  | { jsonrpc: '2.0'; id: JsonRpcId; error: { code: number; message: string; data?: unknown } };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

const fail = (id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id,
  error: { code, message, ...(data === undefined ? {} : { data }) },
});

export interface McpContext {
  api: ApiCall;
  /** Read-only token: write tools are not listed and cannot be called. */
  readOnly: boolean;
  version: string;
}

function tools(context: McpContext) {
  return MCP_TOOLS.filter((tool) => tool.readOnly || !context.readOnly);
}

async function handle(
  message: z.infer<typeof requestSchema>,
  context: McpContext,
): Promise<JsonRpcResponse | null> {
  const id = message.id ?? null;
  // Notifications (no id) get no answer.
  if (message.id === undefined) return null;
  switch (message.method) {
    case 'initialize': {
      const requested = z.object({ protocolVersion: z.string() }).safeParse(message.params)
        .data?.protocolVersion;
      const protocolVersion =
        requested !== undefined && (MCP_VERSIONS as readonly string[]).includes(requested)
          ? requested
          : MCP_VERSIONS[0];
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'hort', title: 'Hort bookmarks', version: context.version },
          instructions:
            'Hort is the user’s bookmark manager. Search before adding to avoid duplicates; use get_bookmark to read a saved page’s text.',
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list': {
      const names = new Set(tools(context).map((tool) => tool.name));
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: toolDescriptions().filter((tool) => names.has(tool.name)) },
      };
    }
    case 'tools/call': {
      const params = z
        .object({ name: z.string(), arguments: z.unknown().optional() })
        .safeParse(message.params);
      if (!params.success) return fail(id, INVALID_PARAMS, 'Expected name and arguments');
      const tool = tools(context).find((candidate) => candidate.name === params.data.name);
      if (!tool) return fail(id, INVALID_PARAMS, `Unknown tool: ${params.data.name}`);
      try {
        return { jsonrpc: '2.0', id, result: await tool.call(params.data.arguments, context.api) };
      } catch (error) {
        if (error instanceof ZodError) {
          return fail(id, INVALID_PARAMS, 'Invalid arguments', z.treeifyError(error));
        }
        throw error;
      }
    }
    default:
      return fail(id, METHOD_NOT_FOUND, `Method not found: ${message.method}`);
  }
}

/**
 * One HTTP POST of the Streamable HTTP transport: a JSON-RPC message (or a batch of them, as in
 * older protocol versions). Returns null when only notifications came in (HTTP 202).
 */
export async function handleMcp(
  body: unknown,
  context: McpContext,
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (body === undefined) return fail(null, PARSE_ERROR, 'Parse error');
  const one = async (raw: unknown) => {
    const message = requestSchema.safeParse(raw);
    if (!message.success) return fail(null, INVALID_REQUEST, 'Invalid request');
    return handle(message.data, context);
  };
  if (Array.isArray(body)) {
    if (body.length === 0) return fail(null, INVALID_REQUEST, 'Empty batch');
    const answers = (await Promise.all(body.map(one))).filter(
      (answer): answer is JsonRpcResponse => answer !== null,
    );
    return answers.length > 0 ? answers : null;
  }
  return one(body);
}
