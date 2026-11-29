import { describe, expect, it } from 'vitest';
import { readXbel, writeXbel, type XbelNode } from '../floccus/xbel.js';
import { ORIGIN, createClient, createTestApp } from '../test/harness.js';

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const token = async (scope: 'read' | 'write') =>
    (
      (await (await client.post('/api/tokens', { name: `Floccus ${scope}`, scope })).json()) as {
        token: string;
      }
    ).token;
  const dav = (secret: string) => {
    const auth = `Basic ${Buffer.from(`ada:${secret}`).toString('base64')}`;
    return {
      get: (name = 'bookmarks.xbel') =>
        ctx.app.request(`${ORIGIN}/dav/${name}`, { headers: { authorization: auth } }),
      put: (body: string, name = 'bookmarks.xbel') =>
        ctx.app.request(`${ORIGIN}/dav/${name}`, {
          method: 'PUT',
          body,
          headers: { authorization: auth },
        }),
      del: (name: string) =>
        ctx.app.request(`${ORIGIN}/dav/${name}`, {
          method: 'DELETE',
          headers: { authorization: auth },
        }),
    };
  };
  const list = async () =>
    (
      (await (await client.get('/api/bookmarks?limit=100')).json()) as {
        items: { url: string; title: string; collectionPaths: string[] }[];
      }
    ).items;
  return { ...ctx, client, token, dav, list };
}

const find = (nodes: XbelNode[], test: (node: XbelNode) => boolean): XbelNode | undefined => {
  for (const node of nodes) {
    if (test(node)) return node;
    if (node.kind === 'folder') {
      const inner = find(node.children, test);
      if (inner) return inner;
    }
  }
  return undefined;
};

describe('Floccus (WebDAV XBEL)', () => {
  it('serves the library with stable ids and takes over moves, renames, new and removed items', async () => {
    const { client, token, dav, list } = await setup();
    const work = (await (await client.post('/api/collections', { name: 'Work' })).json()) as {
      id: string;
    };
    await client.post('/api/bookmarks', {
      url: 'https://docs.example/',
      title: 'Docs',
      collectionIds: [work.id],
    });
    await client.post('/api/bookmarks', { url: 'https://loose.example/', title: 'Loose' });
    await client.post('/api/bookmarks', { url: 'https://gone.example/', title: 'Gone' });
    await client.post('/api/notes', { title: 'A note' });
    const sync = dav(await token('write'));

    const first = await (await sync.get()).text();
    expect(await (await sync.get()).text()).toBe(first); // stable ids
    const tree = readXbel(first);
    expect(tree.map((n) => n.title).sort()).toEqual(['Gone', 'Loose', 'Work']);
    expect(first).not.toContain('A note'); // notes have no web address

    // In the browser: rename the folder, move "Loose" into it, delete "Gone", add a new one.
    const highest = Number(/highestId :(\d+):/.exec(first)?.[1]);
    const folder = find(tree, (n) => n.kind === 'folder');
    const loose = find(tree, (n) => n.title === 'Loose');
    if (folder?.kind !== 'folder' || !loose) throw new Error('fixture');
    const edited: XbelNode[] = [
      {
        ...folder,
        title: 'Job',
        children: [
          ...folder.children,
          loose,
          { kind: 'bookmark', id: highest + 1, title: 'New one', url: 'https://new.example/' },
        ],
      },
    ];
    expect((await sync.put(writeXbel(edited, highest + 1))).status).toBe(204);
    const after = await list();
    expect(after.map((b) => [b.title, b.collectionPaths.join()]).sort()).toEqual([
      ['A note', ''],
      ['Docs', 'Job'],
      ['Loose', 'Job'],
      ['New one', 'Job'],
    ]);
    // Deleted in the browser: in the trash, not gone.
    const trash = (await (await client.get('/api/bookmarks?view=trash')).json()) as {
      items: { title: string }[];
    };
    expect(trash.items.map((b) => b.title)).toEqual(['Gone']);
    // The new bookmark keeps the id Floccus gave it.
    expect(await (await sync.get()).text()).toContain(`id="${String(highest + 1)}"`);
  });

  it('refuses uploads that would remove most of the library, and bad files', async () => {
    const { client, token, dav } = await setup();
    for (let i = 0; i < 25; i += 1) {
      await client.post('/api/bookmarks', { url: `https://site${String(i)}.example/` });
    }
    const sync = dav(await token('write'));
    await sync.get();
    expect((await sync.put(writeXbel([], 30))).status).toBe(409);
    expect((await sync.put('{"ciphertext":"…"}')).status).toBe(400);
  });

  it('needs a token; read tokens only download; keeps the lock file', async () => {
    const { token, dav, app } = await setup();
    expect((await app.request(`${ORIGIN}/dav/bookmarks.xbel`)).status).toBe(401);
    const reader = dav(await token('read'));
    expect((await reader.get()).status).toBe(200);
    expect((await reader.put(writeXbel([], 0))).status).toBe(403);

    const writer = dav(await token('write'));
    expect((await writer.get('bookmarks.xbel.lock')).status).toBe(404);
    expect((await writer.put('locked', 'bookmarks.xbel.lock')).status).toBe(201);
    expect(await (await writer.get('bookmarks.xbel.lock')).text()).toBe('locked');
    expect((await writer.del('bookmarks.xbel.lock')).status).toBe(204);
    expect((await writer.get('bookmarks.xbel.lock')).status).toBe(404);

    // Helper files stay few and small.
    for (let i = 0; i < 20; i += 1) {
      expect((await writer.put('x', `extra-${String(i)}`)).status).toBe(201);
    }
    expect((await writer.put('x', 'one-too-many')).status).toBe(409);
    expect((await writer.put('updated', 'extra-0')).status).toBe(201);
    expect((await writer.put('x'.repeat(20_000), 'extra-1')).status).toBe(413);
  });
});
