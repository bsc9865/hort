import { SESSION_COOKIE, SESSION_COOKIE_SECURE } from '@hort/shared';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../app.js';
import { requestProtocol } from './request-info.js';

function isSecure(c: Context<AppEnv>): boolean {
  return requestProtocol(c) === 'https:';
}

export function readSessionCookie(c: Context<AppEnv>): string | undefined {
  return getCookie(c, SESSION_COOKIE_SECURE) ?? getCookie(c, SESSION_COOKIE);
}

export function writeSessionCookie(c: Context<AppEnv>, token: string, expiresAt: Date): void {
  const secure = isSecure(c);
  // With `prefix: 'host'` Hono names the cookie `__Host-hort_session` (= SESSION_COOKIE_SECURE).
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure,
    expires: expiresAt,
    ...(secure ? { prefix: 'host' as const } : {}),
  });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true, prefix: 'host' });
}
