import { lookup } from 'node:dns/promises';
import http from 'node:http';
import { isIP, type Socket } from 'node:net';

/**
 * Outgoing HTTP(S) proxy for companies whose firewall only lets a proxy out (ADR 0081): the
 * usual HTTPS_PROXY, HTTP_PROXY and NO_PROXY variables. Hort still checks the target address
 * itself before it asks the proxy (SSRF protection); the proxy is the administrator's choice
 * and may live in a private network.
 */
export interface ProxySettings {
  /** Proxy for https:// targets (HTTPS_PROXY). */
  https: URL | null;
  /** Proxy for http:// targets (HTTP_PROXY). */
  http: URL | null;
  /** Hosts reached directly: exact names, ".suffix" or "suffix" domains, IPs, or "*". */
  noProxy: string[];
}

const parseProxy = (value: string | undefined): URL | null => {
  if (!value?.trim()) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim())
    ? value.trim()
    : `http://${value.trim()}`;
  const url = new URL(withScheme);
  if (url.protocol !== 'http:') {
    throw new Error(
      `Unsupported proxy scheme ${url.protocol} (only http:// proxies are supported)`,
    );
  }
  return url;
};

export function proxySettingsFromEnv(env: Record<string, string | undefined>): ProxySettings {
  const https = parseProxy(env.HTTPS_PROXY ?? env.https_proxy);
  const plain = parseProxy(env.HTTP_PROXY ?? env.http_proxy);
  return {
    https: https ?? plain,
    http: plain,
    noProxy: (env.NO_PROXY ?? env.no_proxy ?? '')
      .split(/[\s,]+/)
      .map((entry) => entry.trim().toLowerCase().replace(/:\d+$/, ''))
      .filter(Boolean),
  };
}

let current: ProxySettings = proxySettingsFromEnv(process.env);

/** Replaces the settings (start-up checks, tests). */
export function setProxySettings(settings: ProxySettings): void {
  current = settings;
}

export function proxySettings(): ProxySettings {
  return current;
}

const bypassed = (host: string, noProxy: string[]) => {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (name === 'localhost' || name === '127.0.0.1' || name === '::1') return true;
  return noProxy.some((entry) => {
    if (entry === '*') return true;
    if (isIP(name) || isIP(entry)) return name === entry;
    const suffix = entry.startsWith('.') ? entry.slice(1) : entry;
    return name === suffix || name.endsWith(`.${suffix}`);
  });
};

/** The proxy for a target, or null to connect directly. */
export function proxyFor(target: URL, settings = current): URL | null {
  const proxy = target.protocol === 'https:' ? settings.https : settings.http;
  if (!proxy || bypassed(target.hostname, settings.noProxy)) return null;
  return proxy;
}

/** Proxy-Authorization for credentials in the proxy URL (http://user:pass@proxy:3128). */
export function proxyAuthorization(proxy: URL): Record<string, string> {
  if (proxy.username === '') return {};
  const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
  return { 'proxy-authorization': `Basic ${Buffer.from(credentials).toString('base64')}` };
}

/** A tunnel through the proxy to host:port (HTTP CONNECT). */
export function connectThrough(
  proxy: URL,
  host: string,
  port: number,
  signal?: AbortSignal,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const target = `${isIP(host) === 6 ? `[${host}]` : host}:${String(port)}`;
    const req = http.request({
      host: proxy.hostname.replace(/^\[|\]$/g, ''),
      port: proxy.port === '' ? 80 : Number(proxy.port),
      method: 'CONNECT',
      path: target,
      headers: { host: target, ...proxyAuthorization(proxy) },
      ...(signal ? { signal } : {}),
    });
    req.once('connect', (response, socket) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`Proxy refused ${target}: HTTP ${String(response.statusCode)}`));
        return;
      }
      resolve(socket);
    });
    req.once('error', reject);
    req.end();
  });
}

/**
 * Before a request goes through the proxy, the target must not resolve to a blocked address
 * here. A name this server cannot resolve at all is left to the proxy (strict networks only
 * resolve external names there); it cannot point to an address we would block.
 */
export async function proxiedTargetAllowed(
  host: string,
  isAllowed: (address: string) => boolean,
): Promise<boolean> {
  const bare = host.replace(/^\[|\]$/g, '');
  if (isIP(bare)) return isAllowed(bare);
  let addresses: { address: string }[];
  try {
    addresses = await lookup(bare, { all: true });
  } catch {
    return true;
  }
  return addresses.every((entry) => isAllowed(entry.address));
}
