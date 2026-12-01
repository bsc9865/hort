import { createServer, request as httpRequest, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { proxyFor, proxySettingsFromEnv, setProxySettings } from './proxy.js';
import { safeFetch, UrlNotAllowedError } from './safe-fetch.js';

const servers: Server[] = [];
afterEach(() => {
  setProxySettings(proxySettingsFromEnv({}));
  for (const server of servers.splice(0)) server.close();
});
const listen = async (server: Server) => {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
};

/** A company proxy: forwards absolute-URL requests to the test site, tunnels CONNECT. */
async function startProxy(targetPort: number) {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(
      `${req.method ?? ''} ${req.url ?? ''} auth=${req.headers['proxy-authorization'] ?? '-'}`,
    );
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port: targetPort,
        path: new URL(req.url ?? '/').pathname,
        headers: req.headers,
      },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      },
    );
    req.pipe(upstream);
  });
  server.on('connect', (req, socket) => {
    seen.push(`CONNECT ${req.url ?? ''}`);
    if (req.url?.startsWith('forbidden')) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = connect(targetPort, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
  });
  return { port: await listen(server), seen };
}

describe('outgoing proxy (ADR 0081)', () => {
  it('reads the usual variables and honours NO_PROXY', () => {
    const settings = proxySettingsFromEnv({
      HTTPS_PROXY: 'proxy.corp:3128',
      no_proxy: 'intranet.corp, .lan,10.1.2.3:8080',
    });
    expect(settings.https?.href).toBe('http://proxy.corp:3128/');
    expect(settings.http).toBeNull();
    const via = (url: string) => proxyFor(new URL(url), settings)?.host ?? null;
    expect(via('https://example.org/')).toBe('proxy.corp:3128');
    expect(via('http://example.org/')).toBeNull();
    expect(via('https://wiki.intranet.corp/')).toBeNull();
    expect(via('https://nas.lan/')).toBeNull();
    expect(via('https://10.1.2.3/')).toBeNull();
    expect(via('https://localhost/')).toBeNull();
    expect(() => proxySettingsFromEnv({ HTTPS_PROXY: 'socks5://proxy:1080' })).toThrow(/only http/);
  });

  it('sends page requests through the proxy, with its credentials', async () => {
    const site = await listen(createServer((_req, res) => res.end('<title>Via proxy</title>')));
    const proxy = await startProxy(site);
    setProxySettings(
      proxySettingsFromEnv({ HTTP_PROXY: `http://hort:s3cret@127.0.0.1:${String(proxy.port)}` }),
    );
    // Not resolvable here: the proxy resolves it (strict company networks).
    const res = await safeFetch('http://page.hort-proxy-test.invalid/article', {
      maxBytes: 10_000,
      isAllowedAddress: () => true,
    });
    expect(res.body.toString()).toContain('Via proxy');
    expect(proxy.seen).toEqual([
      `GET http://page.hort-proxy-test.invalid/article auth=Basic ${Buffer.from('hort:s3cret').toString('base64')}`,
    ]);
  });

  it('tunnels HTTPS with CONNECT and still refuses blocked targets', async () => {
    const proxy = await startProxy(1);
    setProxySettings(
      proxySettingsFromEnv({ HTTPS_PROXY: `http://127.0.0.1:${String(proxy.port)}` }),
    );
    await expect(
      safeFetch('https://forbidden.hort-proxy-test.invalid/', { maxBytes: 100 }),
    ).rejects.toThrow();
    expect(proxy.seen).toEqual(['CONNECT forbidden.hort-proxy-test.invalid:443']);
    // Private addresses are refused before the proxy is asked.
    await expect(safeFetch('https://10.0.0.1/', { maxBytes: 100 })).rejects.toBeInstanceOf(
      UrlNotAllowedError,
    );
    expect(proxy.seen).toHaveLength(1);
  });
});

describe('archiving through the outgoing proxy', () => {
  it('passes the browser’s requests and tunnels on to the company proxy', async () => {
    const { SsrfProxy } = await import('../archive/proxy.js');
    const site = await listen(createServer((_req, res) => res.end('archived via proxy')));
    const company = await startProxy(site);
    setProxySettings(
      proxySettingsFromEnv({
        HTTP_PROXY: `http://127.0.0.1:${String(company.port)}`,
        HTTPS_PROXY: `http://127.0.0.1:${String(company.port)}`,
      }),
    );
    const local = new SsrfProxy(() => true);
    const port = await local.start();
    try {
      const body = await new Promise<string>((resolve, reject) => {
        httpRequest(
          { host: '127.0.0.1', port, path: 'http://page.hort-proxy-test.invalid/x' },
          (res) => {
            let text = '';
            res.on('data', (chunk: Buffer) => (text += chunk.toString()));
            res.on('end', () => {
              resolve(text);
            });
          },
        )
          .on('error', reject)
          .end();
      });
      expect(body).toBe('archived via proxy');
      const status = await new Promise<number>((resolve, reject) => {
        httpRequest({
          host: '127.0.0.1',
          port,
          method: 'CONNECT',
          path: 'secure.hort-proxy-test.invalid:443',
        })
          .on('connect', (res, socket) => {
            socket.destroy();
            resolve(res.statusCode ?? 0);
          })
          .on('error', reject)
          .end();
      });
      expect(status).toBe(200);
      expect(company.seen).toEqual([
        'GET http://page.hort-proxy-test.invalid/x auth=-',
        'CONNECT secure.hort-proxy-test.invalid:443',
      ]);
    } finally {
      await local.stop();
    }
  });
});
