import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { onlyLoopbackV4, startFixtureServer } from '../test/http-fixture.js';
import { FetchFailedError, UrlNotAllowedError, safeFetch } from './safe-fetch.js';

let fixture: Awaited<ReturnType<typeof startFixtureServer>>;

beforeAll(async () => {
  fixture = await startFixtureServer({
    '/page': (_req, res) =>
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<p>hi</p>'),
    '/redirect': (_req, res) => res.writeHead(302, { location: '/page' }).end(),
    '/loop': (_req, res) => res.writeHead(301, { location: '/loop' }).end(),
    '/to-private': (_req, res) => res.writeHead(302, { location: 'http://[::1]:9/secret' }).end(),
    '/to-file': (_req, res) => res.writeHead(302, { location: 'file:///etc/passwd' }).end(),
    '/missing': (_req, res) => res.writeHead(404).end(),
    '/big': (_req, res) =>
      res.writeHead(200, { 'content-length': '5000000' }).end(Buffer.alloc(10)),
    '/stream': (_req, res) => {
      res.writeHead(200);
      for (let i = 0; i < 20; i++) res.write(Buffer.alloc(100_000));
      res.end();
    },
    '/gzip': (_req, res) =>
      res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync(Buffer.from('compressed!'))),
    '/bomb': (_req, res) =>
      res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync(Buffer.alloc(50_000_000))),
    '/hang': () => {
      // never responds
    },
    '/headers': (req, res) => res.writeHead(200).end(JSON.stringify(req.headers)),
  });
});
afterAll(async () => {
  await fixture.close();
});

const fetchFixture = (
  path: string,
  extra: { maxBytes?: number; timeoutMs?: number; truncate?: boolean } = {},
) =>
  safeFetch(`${fixture.origin}${path}`, {
    maxBytes: extra.maxBytes ?? 1_000_000,
    isAllowedAddress: onlyLoopbackV4,
    ...(extra.timeoutMs ? { timeoutMs: extra.timeoutMs } : {}),
    ...(extra.truncate ? { truncate: true } : {}),
  });

async function expectFailure(promise: Promise<unknown>, kind: string) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(FetchFailedError);
  expect((error as FetchFailedError).kind).toBe(kind);
}

describe('safeFetch', () => {
  it('returns body, content type and final URL', async () => {
    const res = await fetchFixture('/page');
    expect(res.body.toString()).toBe('<p>hi</p>');
    expect(res.contentType).toBe('text/html');
    expect(res.url).toBe(`${fixture.origin}/page`);
  });

  it('follows relative redirects', async () => {
    expect((await fetchFixture('/redirect')).url).toBe(`${fixture.origin}/page`);
  });

  it('identifies itself and asks for compressed content', async () => {
    const headers = JSON.parse((await fetchFixture('/headers')).body.toString()) as Record<
      string,
      string
    >;
    expect(headers['user-agent']).toMatch(/Hort/);
    expect(headers['accept-encoding']).toContain('gzip');
  });

  it('decompresses gzip', async () => {
    expect((await fetchFixture('/gzip')).body.toString()).toBe('compressed!');
  });

  it('limits redirects', async () => {
    await expectFailure(fetchFixture('/loop'), 'too_many_redirects');
  });

  it('blocks redirects to private addresses', async () => {
    await expect(fetchFixture('/to-private')).rejects.toBeInstanceOf(UrlNotAllowedError);
  });

  it('blocks redirects to other schemes', async () => {
    await expect(fetchFixture('/to-file')).rejects.toBeInstanceOf(UrlNotAllowedError);
  });

  it('reports HTTP errors with status', async () => {
    const error = await fetchFixture('/missing').catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: 'http_status', status: 404 });
  });

  it('rejects responses declared too large', async () => {
    await expectFailure(fetchFixture('/big'), 'too_large');
  });

  it('stops reading streamed bodies at the limit', async () => {
    await expectFailure(fetchFixture('/stream', { maxBytes: 500_000 }), 'too_large');
  });

  it('keeps the first bytes of a larger body when asked to', async () => {
    const res = await fetchFixture('/stream', { maxBytes: 250_000, truncate: true });
    expect(res.body.length).toBe(250_000);
    expect(res.truncated).toBe(true);
    const whole = await fetchFixture('/stream', { maxBytes: 5_000_000, truncate: true });
    expect(whole.body.length).toBe(2_000_000);
    expect(whole.truncated).toBeUndefined();
  });

  it('truncates decompression bombs as well', async () => {
    const res = await fetchFixture('/bomb', { maxBytes: 1_000_000, truncate: true });
    expect(res.body.length).toBe(1_000_000);
    expect(res.truncated).toBe(true);
  });

  it('stops decompression bombs', async () => {
    await expectFailure(fetchFixture('/bomb', { maxBytes: 1_000_000 }), 'too_large');
  });

  it('times out', async () => {
    await expectFailure(fetchFixture('/hang', { timeoutMs: 150 }), 'timeout');
  });

  describe('default address policy', () => {
    it.each([
      'http://127.0.0.1:1/',
      'http://[::1]:1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/',
    ])('blocks %s', async (url) => {
      await expect(safeFetch(url, { maxBytes: 1000 })).rejects.toBeInstanceOf(UrlNotAllowedError);
    });

    it('blocks hostnames that resolve to loopback', async () => {
      await expect(
        safeFetch(`http://localhost:${String(fixture.port)}/page`, { maxBytes: 1000 }),
      ).rejects.toBeInstanceOf(UrlNotAllowedError);
    });

    it('rejects non-http schemes', async () => {
      await expect(safeFetch('ftp://example.org/', { maxBytes: 1000 })).rejects.toBeInstanceOf(
        UrlNotAllowedError,
      );
    });
  });
});
