import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { userBackupSchema } from '@hort/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { runUserBackup } from '../user-backup/service.js';
import { createClient, createTestApp } from '../test/harness.js';

/** A tiny WebDAV folder in memory: MKCOL, PUT, PROPFIND (depth 1) and DELETE. */
function fakeWebDav() {
  const files = new Map<string, string>();
  const auths: string[] = [];
  const server: Server = createServer((req, res) => {
    auths.push(req.headers.authorization ?? '');
    const name = decodeURIComponent((req.url ?? '').replace(/^\/dav\/?/, ''));
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      if (req.method === 'MKCOL') res.writeHead(files.size > 0 ? 405 : 201).end();
      else if (req.method === 'PUT') {
        files.set(name, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(201).end();
      } else if (req.method === 'PROPFIND') {
        const responses = [...files.keys()]
          .map(
            (file) =>
              `<d:response><d:href>/dav/${encodeURIComponent(file)}</d:href><d:propstat><d:prop><d:getcontentlength>1</d:getcontentlength></d:prop></d:propstat></d:response>`,
          )
          .join('');
        res
          .writeHead(207, { 'content-type': 'application/xml' })
          .end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${responses}</d:multistatus>`);
      } else if (req.method === 'DELETE') {
        files.delete(name);
        res.writeHead(204).end();
      } else res.writeHead(405).end();
    });
  });
  return new Promise<{ url: string; files: Map<string, string>; auths: string[]; server: Server }>(
    (resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo;
        resolve({ url: `http://127.0.0.1:${String(port)}/dav`, files, auths, server });
      });
    },
  );
}

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function setup() {
  // The test app may only reach 127.0.0.1 – where the fake WebDAV folder listens.
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const dav = await fakeWebDav();
  servers.push(dav.server);
  const settings = async () =>
    userBackupSchema.parse(await (await client.get('/api/settings/backup')).json());
  return { ...ctx, client, dav, settings };
}

describe('personal backups (ADR 0093)', () => {
  it('writes the JSON export to the WebDAV folder, without ever returning the password', async () => {
    const { client, dav, settings, services } = await setup();
    expect(await settings()).toMatchObject({ allowed: true, enabled: false, lastRun: null });
    await client.post('/api/bookmarks', { url: 'https://kept.example/', title: 'Kept' });

    const put = await client.put('/api/settings/backup', {
      enabled: true,
      url: dav.url,
      username: 'ada',
      password: 'app-password',
      frequency: 'daily',
      keep: 7,
    });
    expect(put.status).toBe(200);
    const body = (await put.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ hasPassword: true, username: 'ada' });
    expect(JSON.stringify(body)).not.toContain('app-password');

    expect((await client.post('/api/settings/backup/run', {})).status).toBe(202);
    while ((await services.worker.runDue()) > 0);
    const [name, content] = [...dav.files.entries()][0] ?? ['', ''];
    expect(name).toMatch(/^hort-export-.*\.json$/);
    expect(content).toContain('https://kept.example/');
    expect(dav.auths).toContain(`Basic ${Buffer.from('ada:app-password').toString('base64')}`);
    expect((await settings()).lastRun).toMatchObject({ ok: true, file: name, error: null });

    // Saving without a password keeps it.
    await client.put('/api/settings/backup', {
      enabled: true,
      url: dav.url,
      username: 'ada',
      frequency: 'weekly',
      keep: 7,
    });
    expect((await settings()).hasPassword).toBe(true);
  });

  it('keeps only the newest exports', async () => {
    const { client, dav, db, settings } = await setup();
    await client.put('/api/settings/backup', {
      enabled: true,
      url: dav.url,
      username: '',
      frequency: 'daily',
      keep: 2,
    });
    const userId = (await (await client.get('/api/auth/me')).json()) as { user: { id: string } };
    const deps = { db, version: '1.2.3', isAllowedAddress: () => true };
    for (const day of ['01', '02', '03']) {
      await runUserBackup({ ...deps, now: new Date(`2026-12-${day}T03:00:00Z`) }, userId.user.id);
    }
    expect([...dav.files.keys()].sort()).toEqual([
      'hort-export-2026-12-02T03-00-00Z.json',
      'hort-export-2026-12-03T03-00-00Z.json',
    ]);
    expect((await settings()).lastRun?.ok).toBe(true);
  });

  it('refuses private addresses unless the administrator allows them', async () => {
    const { client, dav, db, settings } = await setup();
    await client.put('/api/settings/backup', {
      enabled: true,
      url: dav.url,
      username: '',
      frequency: 'daily',
      keep: 7,
    });
    const me = (await (await client.get('/api/auth/me')).json()) as { user: { id: string } };
    // No address policy given: the default SSRF guard, which blocks 127.0.0.1.
    const run = await runUserBackup({ db, version: '1.2.3' }, me.user.id);
    expect(run.ok).toBe(false);
    expect(dav.files.size).toBe(0);
    expect((await settings()).lastRun?.error).toMatch(/private network/);
    expect((await settings()).lastRun?.reason).toBe('private_address');
  });

  it('says why a backup failed, for a translated message', async () => {
    const { client, dav, db, settings } = await setup();
    const me = (await (await client.get('/api/auth/me')).json()) as { user: { id: string } };
    const deps = { db, version: '1.2.3', isAllowedAddress: () => true };
    const useUrl = (url: string) =>
      client.put('/api/settings/backup', {
        enabled: true,
        url,
        username: '',
        frequency: 'daily',
        keep: 7,
      });
    // Nothing listens on port 9 (discard): connection refused.
    await useUrl('http://127.0.0.1:9/dav');
    await runUserBackup(deps, me.user.id);
    expect((await settings()).lastRun).toMatchObject({
      ok: false,
      reason: 'unreachable',
      status: null,
    });
    // A server that refuses the sign-in.
    const denied = createServer((_req, res) => res.writeHead(401).end());
    servers.push(denied);
    await new Promise<void>((resolve) => denied.listen(0, '127.0.0.1', resolve));
    const { port } = denied.address() as AddressInfo;
    await useUrl(`http://127.0.0.1:${String(port)}/dav`);
    await runUserBackup(deps, me.user.id);
    expect((await settings()).lastRun).toMatchObject({ reason: 'unauthorized', status: 401 });
    // A run that works clears the reason.
    await useUrl(dav.url);
    await runUserBackup(deps, me.user.id);
    expect((await settings()).lastRun).toMatchObject({ ok: true, reason: null, status: null });
  });

  it('can be switched off by the administrator', async () => {
    const { client, settings } = await setup();
    expect((await client.put('/api/admin/user-backups', { allowed: false })).status).toBe(200);
    expect((await settings()).allowed).toBe(false);
    const put = await client.put('/api/settings/backup', {
      enabled: true,
      url: 'https://cloud.example.org/dav',
      username: '',
      frequency: 'daily',
      keep: 7,
    });
    expect(put.status).toBe(403);
  });
});
