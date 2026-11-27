import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '@hort/db';
import { readZip } from '@hort/importers';
import { backupStatusSchema, exportV1Schema, type UpdateBackupSettings } from '@hort/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import {
  backupFileName,
  DEFAULT_BACKUP_SETTINGS,
  isBackupDue,
  nextBackupAt,
  runBackup,
  saveBackupSettings,
  type StoredBackupSettings,
} from './service.js';
import { parseWebDavListing } from './targets.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const settings = (overrides: Partial<UpdateBackupSettings> = {}): UpdateBackupSettings => {
  const { savedAt: _savedAt, ...base } = DEFAULT_BACKUP_SETTINGS;
  return { ...base, enabled: true, ...overrides };
};

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', {
    email: 'admin@example.org',
    password: 'correct horse',
  });
  await client.post('/api/bookmarks', { url: 'https://example.org/', title: 'Kept', tags: ['a'] });
  const deps = { db: ctx.db, dataDir: ctx.dataDir, version: '1.2.3' };
  return { ...ctx, client, deps };
}

/** A tiny HTTP server that records requests and answers like WebDAV or S3. */
async function fakeServer(handler: (req: IncomingMessage, body: Buffer) => [number, string]) {
  const requests: {
    method: string;
    url: string;
    headers: IncomingMessage['headers'];
    body: Buffer;
  }[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      const [status, text] = handler(req, body);
      res.writeHead(status, { 'content-type': 'application/xml' }).end(text);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => server.close());
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { url: `http://127.0.0.1:${String(port)}`, requests };
}

describe('backup schedule', () => {
  const stored = (overrides: Partial<StoredBackupSettings>): StoredBackupSettings => ({
    ...DEFAULT_BACKUP_SETTINGS,
    enabled: true,
    ...overrides,
  });
  const at = (text: string) => new Date(text);

  it('runs daily at the hour, once, and not for slots before saving', () => {
    const daily = stored({ hour: 3, savedAt: at('2026-06-01T12:00:00').getTime() });
    expect(isBackupDue(daily, null, at('2026-06-01T23:00:00'))).toBe(false);
    expect(isBackupDue(daily, null, at('2026-06-02T03:04:00'))).toBe(true);
    const run = { startedAt: at('2026-06-02T03:05:00').toISOString() } as never;
    expect(isBackupDue(daily, run, at('2026-06-02T10:00:00'))).toBe(false);
    expect(nextBackupAt(daily, run, at('2026-06-02T10:00:00'))).toEqual(at('2026-06-03T03:00:00'));
    expect(isBackupDue({ ...daily, enabled: false }, null, at('2026-06-02T03:04:00'))).toBe(false);
  });

  it('runs weekly on the weekday', () => {
    // 2026-06-07 is a Sunday.
    const weekly = stored({ frequency: 'weekly', weekday: 0, hour: 2, savedAt: 0 });
    expect(
      nextBackupAt(
        weekly,
        { startedAt: at('2026-06-07T02:01:00').toISOString() } as never,
        at('2026-06-08T09:00:00'),
      ),
    ).toEqual(at('2026-06-14T02:00:00'));
    expect(
      isBackupDue(
        weekly,
        { startedAt: at('2026-06-01T02:01:00').toISOString() } as never,
        at('2026-06-07T02:30:00'),
      ),
    ).toBe(true);
  });
});

describe('runBackup', () => {
  it('writes the database and one export per user to the local folder, keeping the newest', async () => {
    const { db, deps, dataDir } = await setup();
    setRegistrationOpen(db, true);
    saveBackupSettings(db, settings({ keep: 2 }));

    const first = await runBackup(deps, new Date('2026-06-01T03:00:00Z'));
    expect(first).toMatchObject({ ok: true, target: 'local', error: null });
    const dir = join(dataDir, 'backups');
    const entries = readZip(readFileSync(join(dir, first.file ?? '')));
    expect(entries.map((e) => e.name)).toEqual([
      'README.txt',
      'manifest.json',
      'hort.db',
      'exports/admin@example.org.json',
    ]);
    const exported = exportV1Schema.parse(JSON.parse(entries[3]?.data.toString() ?? ''));
    expect(exported.bookmarks.map((b) => b.title)).toEqual(['Kept']);
    // The snapshot is a working SQLite database.
    const copy = join(mkdtempSync(join(tmpdir(), 'hort-restore-')), 'hort.db');
    writeFileSync(copy, entries[2]?.data ?? Buffer.alloc(0));
    const restored = openDatabase(copy);
    expect(restored.sqlite.prepare('select title from bookmarks').all()).toEqual([
      { title: 'Kept' },
    ]);
    restored.close();

    await runBackup(deps, new Date('2026-06-02T03:00:00Z'));
    const third = await runBackup(deps, new Date('2026-06-03T03:00:00Z'));
    expect(
      readdirSync(dir)
        .filter((f) => f.endsWith('.zip'))
        .sort(),
    ).toEqual([backupFileName(new Date('2026-06-02T03:00:00Z')), third.file]);
    // No temporary files are left behind.
    expect(readdirSync(join(dir, '.tmp'))).toEqual([]);
  });

  it('records a failure with the reason', async () => {
    const { db, deps } = await setup();
    const blocked = mkdtempSync(join(tmpdir(), 'hort-blocked-'));
    writeFileSync(join(blocked, 'file'), 'x');
    cleanups.push(() => {
      rmSync(blocked, { recursive: true, force: true });
    });
    saveBackupSettings(db, settings({ local: { path: join(blocked, 'file') } }));
    const run = await runBackup(deps);
    expect(run).toMatchObject({ ok: false, file: null });
    expect(run.error).toMatch(/EEXIST|ENOTDIR/);
  });

  it('uploads to WebDAV and deletes old backups there', async () => {
    const { db, deps } = await setup();
    const old = backupFileName(new Date('2020-01-01T00:00:00Z'));
    const server = await fakeServer((req) => {
      if (req.method === 'PROPFIND') {
        return [
          207,
          `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">
            <d:response><d:href>/dav/hort/</d:href></d:response>
            <d:response><d:href>/dav/hort/${old}</d:href><d:propstat><d:prop><d:getcontentlength>10</d:getcontentlength></d:prop></d:propstat></d:response>
            <d:response><d:href>/dav/hort/notes.txt</d:href></d:response>
          </d:multistatus>`,
        ];
      }
      return [req.method === 'MKCOL' ? 405 : 201, ''];
    });
    saveBackupSettings(
      db,
      settings({
        target: 'webdav',
        keep: 1,
        webdav: { url: `${server.url}/dav/hort`, username: 'ada', password: 's3cret' },
      }),
    );
    const run = await runBackup(deps);
    expect(run.ok).toBe(true);
    const put = server.requests.find((r) => r.method === 'PUT');
    expect(put?.url).toBe(`/dav/hort/${run.file ?? ''}`);
    expect(put?.headers.authorization).toBe(
      `Basic ${Buffer.from('ada:s3cret').toString('base64')}`,
    );
    expect(readZip(put?.body ?? Buffer.alloc(0)).map((e) => e.name)).toContain('hort.db');
    expect(server.requests.filter((r) => r.method === 'DELETE').map((r) => r.url)).toEqual([
      `/dav/hort/${old}`,
    ]);
  });

  it('uploads to S3 with a signature, lists by prefix and prunes', async () => {
    const { db, deps } = await setup();
    const old = backupFileName(new Date('2020-01-01T00:00:00Z'));
    const server = await fakeServer((req) => {
      if (req.method === 'GET') {
        return [
          200,
          `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>hort/${old}</Key><Size>10</Size></Contents></ListBucketResult>`,
        ];
      }
      return [req.method === 'DELETE' ? 204 : 200, ''];
    });
    saveBackupSettings(
      db,
      settings({
        target: 's3',
        keep: 1,
        s3: {
          endpoint: server.url,
          region: 'eu-central-1',
          bucket: 'backups',
          prefix: 'hort',
          accessKeyId: 'AKID',
          secretAccessKey: 'SECRET',
          pathStyle: true,
        },
      }),
    );
    const run = await runBackup(deps);
    expect(run.error).toBeNull();
    const put = server.requests.find((r) => r.method === 'PUT');
    expect(put?.url).toBe(`/backups/hort/${run.file ?? ''}`);
    expect(put?.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/eu-central-1\/s3\/aws4_request, SignedHeaders=content-length;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(put?.headers['x-amz-content-sha256']).toBe('UNSIGNED-PAYLOAD');
    const list = server.requests.find((r) => r.method === 'GET');
    expect(list?.url).toBe('/backups/?list-type=2&prefix=hort%2Fhort-backup-');
    expect(server.requests.filter((r) => r.method === 'DELETE').map((r) => r.url)).toEqual([
      `/backups/hort/${old}`,
    ]);
  });

  it('reads PROPFIND answers with other namespace prefixes', () => {
    const name = backupFileName(new Date('2026-01-01T00:00:00Z'));
    expect(
      parseWebDavListing(
        `<D:multistatus xmlns:D="DAV:"><D:response><D:href>/x/${name}</D:href><D:getcontentlength>42</D:getcontentlength></D:response></D:multistatus>`,
      ),
    ).toEqual([{ name, size: 42 }]);
  });
});

describe('backup API', () => {
  it('is for administrators with a session; secrets are never returned', async () => {
    const { client, app, db } = await setup();
    const body = settings({
      target: 's3',
      s3: {
        endpoint: 'https://s3.example.org',
        region: 'x',
        bucket: 'b',
        prefix: '',
        accessKeyId: 'AK',
        secretAccessKey: 'TOP-SECRET',
        pathStyle: true,
      },
    });
    const res = await client.put('/api/admin/backup', body);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('TOP-SECRET');
    expect(backupStatusSchema.parse(JSON.parse(text)).settings.s3.hasSecretAccessKey).toBe(true);
    // Omitting the secret keeps it.
    const { secretAccessKey: _secret, ...withoutSecret } = body.s3;
    const kept = backupStatusSchema.parse(
      await (await client.put('/api/admin/backup', { ...body, s3: withoutSecret })).json(),
    );
    expect(kept.settings.s3.hasSecretAccessKey).toBe(true);
    expect(kept.nextRunAt).not.toBeNull();
    await expectApiError(
      await client.put('/api/admin/backup', { ...body, s3: { ...body.s3, secretAccessKey: '' } }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.put('/api/admin/backup', settings({ local: { path: 'relative/dir' } })),
      400,
      'VALIDATION_FAILED',
    );

    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await bob.get('/api/admin/backup'), 403, 'FORBIDDEN');
    const token = (
      (await (await client.post('/api/tokens', { name: 'x' })).json()) as { token: string }
    ).token;
    const script = createClient(app, { authorization: `Bearer ${token}` });
    await expectApiError(await script.get('/api/admin/backup'), 403, 'FORBIDDEN');
  });

  it('backs up on request and serves local files only by their exact name', async () => {
    const { client, services } = await setup();
    await client.put('/api/admin/backup', settings({ enabled: false }));
    const queued = backupStatusSchema.parse(
      await (await client.post('/api/admin/backup/run', {})).json(),
    );
    expect(queued.running).toBe(true);
    await services.worker.runDue();
    const status = backupStatusSchema.parse(await (await client.get('/api/admin/backup')).json());
    expect(status).toMatchObject({ running: false, nextRunAt: null, lastRun: { ok: true } });
    const [file] = status.localFiles;
    expect(file?.name).toBe(status.lastRun?.file);
    const download = await client.get(`/api/admin/backup/files/${file?.name ?? ''}`);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/zip');
    expect(readZip(Buffer.from(await download.arrayBuffer())).length).toBe(4);
    await expectApiError(
      await client.get('/api/admin/backup/files/..%2Fhort.db'),
      404,
      'NOT_FOUND',
    );
  });
});
