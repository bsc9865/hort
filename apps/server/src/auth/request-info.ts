import type { HttpBindings } from '@hono/node-server';
import type { Context } from 'hono';
import type { AppEnv } from '../app.js';

/** Protocol of the original request (`http:` or `https:`), honoring PUBLIC_URL and trusted proxies. */
export function requestProtocol(c: Context<AppEnv>): string {
  const { config } = c.var.deps;
  if (config.publicOrigin) return new URL(config.publicOrigin).protocol;
  if (config.trustProxy) {
    const forwarded = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
    if (forwarded === 'https' || forwarded === 'http') return `${forwarded}:`;
  }
  return new URL(c.req.url).protocol;
}

/** Origin the app is served from, used for the CSRF origin check. */
export function expectedOrigin(c: Context<AppEnv>): string {
  const { config } = c.var.deps;
  if (config.publicOrigin) return config.publicOrigin;
  const host =
    (config.trustProxy ? c.req.header('x-forwarded-host') : undefined) ?? c.req.header('host');
  return host ? `${requestProtocol(c)}//${host}` : new URL(c.req.url).origin;
}

/** Client IP address for rate limiting. */
export function clientIp(c: Context<AppEnv>): string {
  if (c.var.deps.config.trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  // `c.env` is undefined for app.request() in tests; those requests share one bucket.
  const env = c.env as HttpBindings | undefined;
  return env?.incoming.socket.remoteAddress ?? 'unknown';
}
