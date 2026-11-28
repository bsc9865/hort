import { describe, expect, it } from 'vitest';
import { htmlToText } from '../mcp/tools.js';
import { createClient, createTestApp } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const session = createClient(ctx.app);
  await session.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const token = async (scope: 'read' | 'write') =>
    (
      (await (await session.post('/api/tokens', { name: `MCP ${scope}`, scope })).json()) as {
        token: string;
      }
    ).token;
  const mcp = (secret: string) => {
    const client = createClient(ctx.app, { authorization: `Bearer ${secret}` });
    let id = 0;
    return {
      raw: (body: unknown) => client.post('/api/mcp', body),
      call: async (method: string, params?: unknown) => {
        id += 1;
        const res = await client.post('/api/mcp', { jsonrpc: '2.0', id, method, params });
        expect(res.status).toBe(200);
        return (await res.json()) as {
          result?: Record<string, unknown>;
          error?: { code: number; message: string };
        };
      },
    };
  };
  return { ...ctx, session, token, mcp };
}

const textOf = (result: Record<string, unknown> | undefined) =>
  JSON.parse((result?.content as { text: string }[])[0]?.text ?? 'null') as unknown;

describe('MCP server', () => {
  it('initializes, lists tools and adds, finds and reads bookmarks', async () => {
    const { token, mcp, session } = await setup();
    const client = mcp(await token('write'));
    const init = await client.call('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(init.result).toMatchObject({
      protocolVersion: '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'hort' },
    });
    expect((await client.raw({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(
      202,
    );

    const list = await client.call('tools/list');
    const names = (list.result?.tools as { name: string; inputSchema: { type: string } }[]).map(
      (tool) => tool.name,
    );
    expect(names).toEqual([
      'search_bookmarks',
      'get_bookmark',
      'add_bookmark',
      'update_bookmark',
      'list_tags',
      'list_collections',
    ]);

    await session.post('/api/collections', { name: 'Work' });
    const added = await client.call('tools/call', {
      name: 'add_bookmark',
      arguments: {
        url: 'https://rust.example/book',
        title: 'The Rust book',
        tags: ['rust'],
        collection: 'work',
        note: 'Chapter 4 is the one',
      },
    });
    expect(added.result?.isError).toBeUndefined();
    const saved = (textOf(added.result) as { saved: { id: string; collections: string[] } }).saved;
    expect(saved.collections).toEqual(['Work']);

    const found = await client.call('tools/call', {
      name: 'search_bookmarks',
      arguments: { query: 'rust tag:rust' },
    });
    expect(textOf(found.result)).toMatchObject({
      total: 1,
      bookmarks: [{ title: 'The Rust book', tags: ['rust'] }],
    });

    const one = await client.call('tools/call', {
      name: 'get_bookmark',
      arguments: { id: saved.id },
    });
    expect(textOf(one.result)).toMatchObject({ note: 'Chapter 4 is the one', highlights: [] });

    const updated = await client.call('tools/call', {
      name: 'update_bookmark',
      arguments: { id: saved.id, readState: 'read', tags: ['rust', 'books'] },
    });
    expect(textOf(updated.result)).toMatchObject({
      updated: { readState: 'read', tags: ['books', 'rust'] },
    });
    expect(textOf((await client.call('tools/call', { name: 'list_tags' })).result)).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'rust' })]),
    );
  });

  it('reports errors the way MCP clients expect', async () => {
    const { token, mcp } = await setup();
    const client = mcp(await token('write'));
    expect((await client.call('nope')).error?.code).toBe(-32601);
    expect(
      (await client.call('tools/call', { name: 'search_bookmarks', arguments: {} })).error?.code,
    ).toBe(-32602);
    // An API error is a tool result with isError, so the model can read it.
    const missing = await client.call('tools/call', {
      name: 'get_bookmark',
      arguments: { id: 'missing' },
    });
    expect(missing.result).toMatchObject({ isError: true });
    expect(JSON.stringify(missing.result)).toContain('NOT_FOUND');
    const unknown = await client.call('initialize', { protocolVersion: '1999-01-01' });
    expect(unknown.result?.protocolVersion).toBe('2025-06-18');
    expect((await client.raw({ hello: 'world' })).status).toBe(200);
  });

  it('needs a token; read tokens only see and use reading tools', async () => {
    const { token, mcp, session } = await setup();
    expect((await session.post('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(
      401,
    );
    const reader = mcp(await token('read'));
    const names = ((await reader.call('tools/list')).result?.tools as { name: string }[]).map(
      (tool) => tool.name,
    );
    expect(names).not.toContain('add_bookmark');
    expect(
      (
        await reader.call('tools/call', {
          name: 'add_bookmark',
          arguments: { url: 'https://x.example/' },
        })
      ).error?.code,
    ).toBe(-32602);
    expect((await reader.call('ping')).result).toEqual({});
  });

  it('turns reader HTML into plain text', () => {
    expect(htmlToText('<h1>Title</h1><p>One &amp; <b>two</b></p><script>x()</script>')).toBe(
      'Title\nOne & two',
    );
  });
});
