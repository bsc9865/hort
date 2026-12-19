import { createRoute, z } from '@hono/zod-openapi';
import { healthResponseSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from './errors.js';
import { createTestApp, expectApiError } from './test/harness.js';

const setup = createTestApp;

describe('GET /api/health', () => {
  it('returns ok with the version', async () => {
    const res = await setup().app.request('/api/health');
    expect(res.status).toBe(200);
    expect(healthResponseSchema.parse(await res.json())).toEqual({
      status: 'ok',
      version: '1.2.3',
      origin: 'http://localhost',
    });
  });

  it('names the public address, so apps can build links that work elsewhere', async () => {
    // The desktop app shows the interface from hort://localhost; links must use the server.
    const byHost = await setup().app.request('http://192.168.1.20:3000/api/health');
    expect(((await byHost.json()) as { origin: string }).origin).toBe('http://192.168.1.20:3000');
    const configured = await setup({ PUBLIC_URL: 'https://hort.example.org/' }).app.request(
      'http://192.168.1.20:3000/api/health',
    );
    expect(((await configured.json()) as { origin: string }).origin).toBe(
      'https://hort.example.org',
    );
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

describe('request size', () => {
  it('rejects oversized bodies before any route reads them, also without a session', async () => {
    const { app } = setup();
    const big = JSON.stringify({ email: 'a@example.org', password: 'x'.repeat(5 * 1024 * 1024) });
    const res = await app.request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body: big,
    });
    await expectApiError(res, 413, 'REQUEST_TOO_LARGE');
  });
});
