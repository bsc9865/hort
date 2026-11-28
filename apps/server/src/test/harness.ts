import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, runMigrations, type DatabaseHandle, type Db } from '@hort/db';
import { apiErrorSchema, type ApiError } from '@hort/shared';
import { afterEach, expect, vi, type Mock } from 'vitest';
import { createApp, type App } from '../app.js';
import { loadConfig } from '../config.js';
import type { Logger } from '../logger.js';
import { createServices, type Services } from '../services.js';
import type { InboxMail } from '../mail/inbox.js';
import type { OutgoingMail } from '../mail/mailer.js';
import { onlyLoopbackV4 } from './http-fixture.js';

const openHandles: DatabaseHandle[] = [];
const tempDirs: string[] = [];
afterEach(() => {
  for (const handle of openHandles.splice(0)) handle.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export const ORIGIN = 'http://localhost';

/** Fresh app with an in-memory, migrated database. */
export interface TestContext {
  app: App;
  db: Db;
  logError: Mock;
  /** Not started: call `services.worker.runDue()` to process background jobs. */
  services: Services;
  /** Temporary DATA_DIR of this app (deleted after the test file). */
  dataDir: string;
  /** Mails the app sent (ADR 0065). */
  mails: OutgoingMail[];
  /** Unseen mails of the fake "save by e-mail" mailbox (ADR 0066). */
  inbox: InboxMail[];
}

export function createTestApp(
  env: Record<string, string> = {},
  options: { chromiumPath?: string | null } = {},
): TestContext {
  const database = openDatabase(':memory:');
  runMigrations(database.db);
  openHandles.push(database);
  const logError = vi.fn();
  const logger: Logger = { info: vi.fn(), error: logError };
  // No web build by default, so tests can add their own routes without the SPA fallback.
  const dataDir = mkdtempSync(join(tmpdir(), 'hort-test-'));
  tempDirs.push(dataDir);
  const config = loadConfig({
    NODE_ENV: 'test',
    WEB_DIR: '/nonexistent-hort-web',
    DATA_DIR: dataDir,
    ...env,
  });
  const mails: OutgoingMail[] = [];
  const inbox: InboxMail[] = [];
  // Outgoing fetches may only reach local fixture servers (127.0.0.1).
  const services = createServices(config, database.db, logger, {
    isAllowedAddress: onlyLoopbackV4,
    linkCheckSpacingMs: 0,
    // No browser unless a test asks for one (archiving launches Chromium).
    chromiumPath: options.chromiumPath ?? null,
    // A mailbox tests fill with `inbox.push(…)`; read mails count as seen.
    mailInbox: {
      read: () => {
        const mails = inbox.splice(0, inbox.length);
        return Promise.resolve({ mails, done: () => Promise.resolve() });
      },
    },
    // Mails are recorded, never sent.
    mailSender: (_settings, mail) => {
      mails.push(mail);
      return Promise.resolve();
    },
  });
  const app = createApp({ config, db: database.db, version: '1.2.3', logger, services });
  return { app, db: database.db, logError, services, dataDir, mails, inbox };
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
    patch: (path: string, body?: unknown, headers?: Record<string, string>) =>
      request('PATCH', path, body, headers),
    put: (path: string, body?: unknown, headers?: Record<string, string>) =>
      request('PUT', path, body, headers),
    delete: (path: string, headers?: Record<string, string>) =>
      request('DELETE', path, undefined, headers),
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
