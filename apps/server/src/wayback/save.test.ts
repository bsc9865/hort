import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createClient, createTestApp } from '../test/harness.js';

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/** A stand-in for web.archive.org/save that records what it was asked to keep. */
async function savePageNow() {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(decodeURIComponent((req.url ?? '').replace(/^\/save\//, '')));
    res.writeHead(200).end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${String(port)}/save`, asked };
}

describe('sending new bookmarks to the Wayback Machine (ADR 0097)', () => {
  it('sends public pages only after opting in, never private addresses', async () => {
    const wayback = await savePageNow();
    const { app, services } = createTestApp({ WAYBACK_SAVE_URL: wayback.url });
    const client = createClient(app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const drain = async () => {
      while ((await services.worker.runDue()) > 0) {
        // until the queue is empty
      }
    };

    // Off by default.
    await client.post('/api/bookmarks', { url: 'http://93.184.216.34/before' });
    await drain();
    expect(wayback.asked).toEqual([]);

    await client.patch('/api/settings', { waybackSave: true });
    await client.post('/api/bookmarks', { url: 'http://93.184.216.34/page' });
    await client.post('/api/bookmarks', { url: 'http://192.168.1.5/intranet' });
    await drain();
    expect(wayback.asked).toEqual(['http://93.184.216.34/page']);
  });
});
