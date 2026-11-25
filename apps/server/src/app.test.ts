import { createRoute, z } from '@hono/zod-openapi';
import { openDatabase, runMigrations } from '@hort/db';
import { apiErrorSchema, healthResponseSchema } from '@hort/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { AppError } from './errors.js';
import type { Logger } from './logger.js';

const openHandles: (() => void)[] = [];
afterEach(() => {
  for (const close of openHandles.splice(0)) close();
});

function setup() {
  const database = openDatabase(':memory:');
  runMigrations(database.db);
  openHandles.push(database.close);
  const logError = vi.fn();
  const logger: Logger = { info: vi.fn(), error: logError };
  const config = loadConfig({ NODE_ENV: 'test' });
  const app = createApp({ config, db: database.db, version: '1.2.3', logger });
  return { app, logError };
}

async function expectApiError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const body = apiErrorSchema.parse(await res.json());
  expect(body.error.code).toBe(code);
  return body;
}

describe('GET /api/health', () => {
  it('returns ok with the version', async () => {
    const res = await setup().app.request('/api/health');
    expect(res.status).toBe(200);
    expect(healthResponseSchema.parse(await res.json())).toEqual({
      status: 'ok',
      version: '1.2.3',
    });
  });
});

describe('GET /api/openapi.json', () => {
  it('documents the health route and named schemas', async () => {
    const res = await setup().app.request('/api/openapi.json');
    expect(res.status).toBe(200);
    const doc = (await res.json()) as {
      openapi: string;
      info: { version: string };
      paths: Record<string, unknown>;
      components?: { schemas?: Record<string, unknown> };
    };
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.version).toBe('1.2.3');
    expect(doc.paths).toHaveProperty('/health');
    expect(doc.components?.schemas).toHaveProperty('HealthResponse');
  });
});

describe('error handling', () => {
  it('returns NOT_FOUND for unknown routes', async () => {
    await expectApiError(await setup().app.request('/api/nope'), 404, 'NOT_FOUND');
  });

  it('renders AppError with its code and status', async () => {
    const { app } = setup();
    app.get('/test/app-error', () => {
      throw new AppError('EMAIL_TAKEN');
    });
    await expectApiError(await app.request('/test/app-error'), 409, 'EMAIL_TAKEN');
  });

  it('hides unexpected errors behind INTERNAL and logs them', async () => {
    const { app, logError } = setup();
    app.get('/test/crash', () => {
      throw new Error('secret detail');
    });
    const body = await expectApiError(await app.request('/test/crash'), 500, 'INTERNAL');
    expect(body.error.message).not.toContain('secret');
    expect(logError).toHaveBeenCalledOnce();
  });

  describe('request validation', () => {
    function appWithEcho() {
      const { app } = setup();
      app.openapi(
        createRoute({
          method: 'post',
          path: '/test/echo',
          request: {
            body: {
              content: { 'application/json': { schema: z.object({ name: z.string().min(2) }) } },
            },
          },
          responses: { 200: { description: 'ok' } },
        }),
        (c) => c.json(c.req.valid('json'), 200),
      );
      return app;
    }

    const post = (body: string) =>
      appWithEcho().request('/test/echo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });

    it('returns VALIDATION_FAILED with field issues', async () => {
      const body = await expectApiError(await post('{"name":"x"}'), 400, 'VALIDATION_FAILED');
      expect(body.error.issues?.[0]?.path).toEqual(['name']);
    });

    it('returns VALIDATION_FAILED for malformed JSON', async () => {
      await expectApiError(await post('{not json'), 400, 'VALIDATION_FAILED');
    });

    it('passes valid input through', async () => {
      const res = await post('{"name":"Ada"}');
      expect(res.status).toBe(200);
    });
  });
});
