import { lookup } from 'node:dns/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP, connect, type AddressInfo, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import {
  connectThrough,
  proxiedTargetAllowed,
  proxyAuthorization,
  proxyFor,
} from '../fetch/proxy.js';

/** Hop-by-hop and proxy headers that must not be forwarded. */
const HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export class BlockedAddressError extends Error {
  constructor(host: string) {
    super(`${host} resolves to a blocked address`);
    this.name = 'BlockedAddressError';
  }
}

/**
 * Resolves a host and returns an address to connect to, refusing hosts with any blocked
 * address (the same rule as `safeFetch`: all addresses must be allowed, no DNS-rebinding gap
 * because we connect to the checked address ourselves).
 */
export async function resolveAllowed(
  host: string,
  isAllowed: (address: string) => boolean,
): Promise<string> {
  const bare = host.replace(/^\[|\]$/g, '');
  if (isIP(bare)) {
    if (!isAllowed(bare)) throw new BlockedAddressError(bare);
    return bare;
  }
  const addresses = await lookup(bare, { all: true });
  if (addresses.length === 0 || addresses.some((entry) => !isAllowed(entry.address))) {
    throw new BlockedAddressError(bare);
  }
  return addresses[0]?.address ?? bare;
}

/**
 * Local forward proxy for the archiving browser (ADR 0032). Chromium sends every request
 * through it (also loopback, see `--proxy-bypass-list=<-loopback>`), and it only connects to
 * addresses the SSRF policy allows – including after redirects and for every subresource.
 */
export class SsrfProxy {
  private server: http.Server | null = null;
  private readonly sockets = new Set<Socket | Duplex>();
  /** Hosts refused since the last `takeBlocked()` (to report "blocked" for a page). */
  private blocked = new Set<string>();

  constructor(private readonly isAllowed: (address: string) => boolean) {}

  async start(): Promise<number> {
    if (this.server) return (this.server.address() as AddressInfo).port;
    const server = http.createServer((req, res) => {
      void this.forward(req, res);
    });
    server.on('connect', (req: IncomingMessage, client: Duplex, head: Buffer) => {
      void this.tunnel(req, client, head);
    });
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    this.server = server;
    return (server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    const { server } = this;
    if (!server) return;
    this.server = null;
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }

  takeBlocked(): Set<string> {
    const blocked = this.blocked;
    this.blocked = new Set();
    return blocked;
  }

  /** HTTPS and other tunnels: CONNECT host:port. */
  private async tunnel(req: IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
    this.sockets.add(client);
    client.on('close', () => this.sockets.delete(client));
    client.on('error', () => client.destroy());
    const target = req.url ?? '';
    const separator = target.lastIndexOf(':');
    const host = target.slice(0, separator);
    const port = Number(target.slice(separator + 1));
    if (!host || !Number.isInteger(port) || port <= 0 || port > 65_535) {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const bare = host.replace(/^\[|\]$/g, '');
    // Through the company's outgoing proxy, if there is one (ADR 0081).
    const outgoing = proxyFor(
      new URL(`https://${isIP(bare) === 6 ? `[${bare}]` : bare}:${String(port)}`),
    );
    if (outgoing) {
      if (!(await proxiedTargetAllowed(bare, this.isAllowed))) {
        this.blocked.add(bare);
        client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
        return;
      }
      let tunnel: Socket;
      try {
        tunnel = await connectThrough(outgoing, bare, port);
      } catch {
        client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        return;
      }
      this.sockets.add(tunnel);
      tunnel.on('close', () => {
        this.sockets.delete(tunnel);
        client.destroy();
      });
      tunnel.on('error', () => client.destroy());
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) tunnel.write(head);
      tunnel.pipe(client);
      client.pipe(tunnel);
      return;
    }
    let address: string;
    try {
      address = await resolveAllowed(host, this.isAllowed);
    } catch {
      this.blocked.add(bare);
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = connect({ host: address, port }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    this.sockets.add(upstream);
    upstream.on('close', () => {
      this.sockets.delete(upstream);
      client.destroy();
    });
    upstream.on('error', () => {
      client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    });
  }

  /** Plain HTTP: the request line carries the absolute URL. */
  private async forward(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let url: URL;
    try {
      url = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (url.protocol !== 'http:') {
      res.writeHead(400).end();
      return;
    }
    const bare = url.hostname.replace(/^\[|\]$/g, '');
    const outgoing = proxyFor(url);
    let address = '';
    try {
      if (outgoing) {
        if (!(await proxiedTargetAllowed(bare, this.isAllowed)))
          throw new BlockedAddressError(bare);
      } else {
        address = await resolveAllowed(url.hostname, this.isAllowed);
      }
    } catch {
      this.blocked.add(bare);
      res.writeHead(403).end();
      return;
    }
    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (value !== undefined && !HOP_HEADERS.has(name)) headers[name] = value;
    }
    headers.host = url.host;
    const upstream = http.request(
      outgoing
        ? {
            // The company's proxy gets the absolute URL (ADR 0081).
            host: outgoing.hostname.replace(/^\[|\]$/g, ''),
            port: outgoing.port === '' ? 80 : Number(outgoing.port),
            method: req.method,
            path: url.href,
            headers: { ...headers, ...proxyAuthorization(outgoing) },
            agent: false,
          }
        : {
            host: address,
            port: url.port === '' ? 80 : Number(url.port),
            method: req.method,
            path: `${url.pathname}${url.search}`,
            headers,
            // Node's own env proxy (NODE_USE_ENV_PROXY) must not take over here.
            agent: false,
          },
      (response) => {
        const out: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(response.headers)) {
          if (value !== undefined && !HOP_HEADERS.has(name)) out[name] = value;
        }
        res.writeHead(response.statusCode ?? 502, out);
        response.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  }
}
