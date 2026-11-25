import { openDatabase, runMigrations, type DatabaseHandle, type Db } from '@hort/db';
import { apiErrorSchema, type ApiError } from '@hort/shared';
import { afterEach, expect, vi, type Mock } from 'vitest';
import { createApp, type App } from '../app.js';
import { loadConfig } from '../config.js';
import type { Logger } from '../logger.js';

const openHandles: DatabaseHandle[] = [];
afterEach(() => {
  for (const handle of openHandles.splice(0)) handle.close();
});

export const ORIGIN = 'http://localhost';

/** Fresh app with an in-memory, migrated database. */
export interface TestContext {
  app: App;
  db: Db;
  logError: Mock;
}

export function createTestApp(env: Record<string, string> = {}): TestContext {
  const database = openDatabase(':memory:');
  runMigrations(database.db);
  openHandles.push(database);
  const logError = vi.fn();
  const logger: Logger = { info: vi.fn(), error: logError };
  // No web build by default, so tests can add their own routes without the SPA fallback.
  const config = loadConfig({ NODE_ENV: 'test', WEB_DIR: '/nonexistent-hort-web', ...env });
  const app = createApp({ config, db: database.db, version: '1.2.3', logger });
  return { app, db: database.db, logError };
}

/** Minimal browser-like client: keeps cookies and sends a same-origin Origin header. */
export function createClient(app: App, defaultHeaders: Record<string, string> = {}) {
  const cookies = new Map<string, string>();

  async function request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const res = await app.request(`${ORIGIN}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(method === 'GET' ? {} : { origin: ORIGIN }),
        ...(cookies.size > 0
          ? { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') }
          : {}),
        ...defaultHeaders,
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const header of res.headers.getSetCookie()) {
      const [pair = '', ...attributes] = header.split(';');
      const [name = '', value = ''] = pair.split('=');
      const expired = attributes.some((a) => /max-age=0/i.test(a.trim()));
      if (expired || value === '') cookies.delete(name.trim());
      else cookies.set(name.trim(), value);
    }
    return res;
  }

  return {
    cookies,
    get: (path: string, headers?: Record<string, string>) =>
      request('GET', path, undefined, headers),
    post: (path: string, body?: unknown, headers?: Record<string, string>) =>
      request('POST', path, body, headers),
  };
}

export async function expectApiError(
  res: Response,
  status: number,
  code: string,
): Promise<ApiError> {
  expect(res.status).toBe(status);
  const body = apiErrorSchema.parse(await res.json());
  expect(body.error.code).toBe(code);
  return body;
}
