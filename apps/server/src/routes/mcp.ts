import { Hono } from 'hono';
import type { AppEnv } from '../app.js';
import { AppError } from '../errors.js';
import { handleMcp } from '../mcp/protocol.js';

/**
 * MCP server (Model Context Protocol, Streamable HTTP transport with JSON answers) so AI
 * assistants can search and add bookmarks with an API token (ADR 0053). Tool calls go through
 * the REST API with the same token, so scopes and validation are those of the API.
 */
export function mcpRoutes(fetchApi: (path: string, init: RequestInit) => Promise<Response>) {
  const router = new Hono<AppEnv>();

  router.post('/mcp', async (c) => {
    const token = c.var.apiToken;
    const authorization = c.req.header('authorization');
    // Only API tokens: assistants are no browsers, and a cookie session must not be usable here.
    if (!token || !authorization) {
      throw new AppError('UNAUTHORIZED', 'Use an API token (Authorization: Bearer …)');
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      // Not JSON: the protocol answers with a parse error.
      body = undefined;
    }
    const answer = await handleMcp(body, {
      readOnly: token.scope === 'read',
      version: c.var.deps.version,
      api: (method, path, payload) =>
        fetchApi(path, {
          method,
          headers: {
            authorization,
            ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        }),
    });
    if (answer === null) return c.body(null, 202);
    return c.json(answer, 200);
  });

  // No server-initiated stream: clients fall back to plain request/response.
  router.get('/mcp', (c) => c.body(null, 405, { Allow: 'POST' }));
  router.delete('/mcp', (c) => c.body(null, 405, { Allow: 'POST' }));

  return router;
}
