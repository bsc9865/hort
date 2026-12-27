import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, runMigrations, type DatabaseHandle } from '@hort/db';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AssetStore } from '../assets/store.js';
import { FetchFailedError, UrlNotAllowedError } from '../fetch/safe-fetch.js';
import { onlyLoopbackV4, startFixtureServer } from '../test/http-fixture.js';
import { ICO, PNG_1X1 } from '../test/images.js';
import { MetadataService } from './service.js';

let fixture: Awaited<ReturnType<typeof startFixtureServer>>;
let pageHits = 0;

beforeAll(async () => {
  fixture = await startFixtureServer({
    '/article': (_req, res) => {
      pageHits += 1;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`
        <html><head>
          <title>Ignored</title>
          <meta property="og:title" content="Great Article">
          <meta name="description" content="About things">
          <meta property="og:image" content="/cover.png">
          <link rel="icon" href="/broken.png" sizes="64x64">
          <link rel="icon" href="/icon.png" sizes="32x32">
        </head><body>…</body></html>`);
    },
    // Like a YouTube channel page: the head, then megabytes of inline script.
    '/huge': (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.write(
        '<html><head><title>Huge Channel</title><link rel="icon" href="/icon.png"></head><body><script>',
      );
      for (let i = 0; i < 30; i++) res.write('x'.repeat(100_000));
      res.end('</script></body></html>');
    },
    // A picture larger than the page limit must not become a cut-off preview.
    '/big-photo': (_req, res) => {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(Buffer.concat([PNG_1X1, Buffer.alloc(3 * 1024 * 1024)]));
    },
    '/plain': (_req, res) =>
      res.writeHead(200, { 'content-type': 'text/html' }).end('<p>no head</p>'),
    '/doc.pdf': (_req, res) =>
      res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF-1.7'),
    '/photo': (_req, res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG_1X1),
    '/cover.png': (_req, res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG_1X1),
    '/broken.png': (_req, res) =>
      res.writeHead(200, { 'content-type': 'image/png' }).end('<html>not an image</html>'),
    '/icon.png': (_req, res) => res.writeHead(200, { 'content-type': 'image/png' }).end(PNG_1X1),
    '/favicon.ico': (_req, res) => res.writeHead(200).end(ICO),
    '/to-private': (_req, res) => res.writeHead(302, { location: 'http://10.0.0.1/' }).end(),
  });
});
afterAll(async () => {
  await fixture.close();
});

let handle: DatabaseHandle;
let dir: string;
let service: MetadataService;
beforeEach(() => {
  handle = openDatabase(':memory:');
  runMigrations(handle.db);
  dir = mkdtempSync(join(tmpdir(), 'hort-meta-'));
  service = new MetadataService({
    assets: new AssetStore(handle.db, dir),
    isAllowedAddress: onlyLoopbackV4,
  });
  pageHits = 0;
});
afterEach(() => {
  handle.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('MetadataService', () => {
  it('extracts metadata and stores favicon and preview image', async () => {
    const meta = await service.fetch(`${fixture.origin}/article`);
    expect(meta).toMatchObject({
      finalUrl: `${fixture.origin}/article`,
      title: 'Great Article',
      description: 'About things',
    });
    // /broken.png is not an image, so the next candidate is used.
    expect(meta.faviconAssetId).toMatch(/^[0-9a-f]{64}$/);
    expect(meta.previewImageAssetId).toBe(meta.faviconAssetId); // same bytes → same asset
  });

  it('reads the head of pages larger than the limit', async () => {
    const meta = await service.fetch(`${fixture.origin}/huge`);
    expect(meta.title).toBe('Huge Channel');
    expect(meta.faviconAssetId).not.toBeNull();
  });

  it('does not keep a cut-off picture as preview', async () => {
    expect((await service.fetch(`${fixture.origin}/big-photo`)).previewImageAssetId).toBeNull();
  });

  it('falls back to /favicon.ico', async () => {
    const meta = await service.fetch(`${fixture.origin}/plain`);
    expect(meta).toMatchObject({ title: null, description: null, previewImageAssetId: null });
    expect(meta.faviconAssetId).not.toBeNull();
  });

  it('handles non-HTML documents and images', async () => {
    expect(await service.fetch(`${fixture.origin}/doc.pdf`)).toMatchObject({
      title: null,
      previewImageAssetId: null,
    });
    expect((await service.fetch(`${fixture.origin}/photo`)).previewImageAssetId).not.toBeNull();
  });

  it('caches results per normalized URL', async () => {
    await service.fetch(`${fixture.origin}/article`);
    await service.fetch(`${fixture.origin}/article#comments`);
    await service.fetch(`${fixture.origin}/article/?utm_source=x`);
    expect(pageHits).toBe(1);
  });

  it('propagates page failures and does not cache them', async () => {
    await expect(service.fetch(`${fixture.origin}/missing`)).rejects.toBeInstanceOf(
      FetchFailedError,
    );
    await expect(service.fetch(`${fixture.origin}/to-private`)).rejects.toBeInstanceOf(
      UrlNotAllowedError,
    );
  });
});
