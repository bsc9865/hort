import { eq, sessions, users } from '@hort/db';
import { authResponseSchema, authStatusSchema, sessionResponseSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

const ada = { email: 'Ada@Example.org', password: 'correct horse' };
const bob = { email: 'bob@example.org', password: 'battery staple' };

async function userFrom(res: Response) {
  return authResponseSchema.parse(await res.json()).user;
}

describe('GET /api/auth/status', () => {
  it('requires setup on an empty instance, then closes registration', async () => {
    const { app } = createTestApp();
    const client = createClient(app);
    expect(authStatusSchema.parse(await (await client.get('/api/auth/status')).json())).toEqual({
      setupRequired: true,
      registrationOpen: true,
      mailEnabled: false,
      ssoLabel: null,
      ssoOnly: false,
      publicLinks: true,
      publicFeeds: true,
    });
    await client.post('/api/auth/register', ada);
    expect(authStatusSchema.parse(await (await client.get('/api/auth/status')).json())).toEqual({
      setupRequired: false,
      registrationOpen: false,
      mailEnabled: false,
      ssoLabel: null,
      ssoOnly: false,
      publicLinks: true,
      publicFeeds: true,
    });
  });
});

describe('POST /api/auth/register', () => {
  it('makes the first user admin, normalizes the email and signs in', async () => {
    const { app } = createTestApp();
    const client = createClient(app);
    const res = await client.post('/api/auth/register', ada);
    expect(res.status).toBe(201);
    const user = await userFrom(res);
    expect(user).toMatchObject({ email: 'ada@example.org', role: 'admin' });
    expect(res.headers.get('set-cookie')).toMatch(/^hort_session=.+; .*HttpOnly/i);
    expect(res.headers.get('set-cookie')).toMatch(/SameSite=Lax/i);
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });

  it('never returns password hashes', async () => {
    const { app } = createTestApp();
    const body = JSON.stringify(
      await (await createClient(app).post('/api/auth/register', ada)).json(),
    );
    expect(body).not.toMatch(/argon2|password/i);
  });

  it('is closed after the first user', async () => {
    const { app } = createTestApp();
    await createClient(app).post('/api/auth/register', ada);
    await expectApiError(
      await createClient(app).post('/api/auth/register', bob),
      403,
      'REGISTRATION_CLOSED',
    );
  });

  it('creates regular users when an admin opened registration', async () => {
    const { app, db } = createTestApp();
    await createClient(app).post('/api/auth/register', ada);
    setRegistrationOpen(db, true);
    const res = await createClient(app).post('/api/auth/register', bob);
    expect(res.status).toBe(201);
    expect((await userFrom(res)).role).toBe('user');
  });

  it('rejects a duplicate email (case-insensitive)', async () => {
    const { app, db } = createTestApp();
    await createClient(app).post('/api/auth/register', ada);
    setRegistrationOpen(db, true);
    await expectApiError(
      await createClient(app).post('/api/auth/register', { ...ada, email: 'ADA@example.org' }),
      409,
      'EMAIL_TAKEN',
    );
  });

  it('only lets one of two concurrent first registrations become admin', async () => {
    const { app } = createTestApp();
    const [a, b] = await Promise.all([
      createClient(app).post('/api/auth/register', ada),
      createClient(app).post('/api/auth/register', bob),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 403]);
  });

  it('validates input', async () => {
    const { app } = createTestApp();
    const body = await expectApiError(
      await createClient(app).post('/api/auth/register', { email: 'x', password: 'short' }),
      400,
      'VALIDATION_FAILED',
    );
    expect(body.error.issues?.map((i) => i.path[0]).sort()).toEqual(['email', 'password']);
  });

  it('takes the locale from the body or Accept-Language', async () => {
    const { app, db } = createTestApp();
    const res = await createClient(app).post('/api/auth/register', ada, {
      'accept-language': 'de-DE,de;q=0.9',
    });
    expect((await userFrom(res)).locale).toBe('de');
    setRegistrationOpen(db, true);
    const res2 = await createClient(app).post(
      '/api/auth/register',
      { ...bob, locale: 'en' },
      {
        'accept-language': 'de',
      },
    );
    expect((await userFrom(res2)).locale).toBe('en');
  });

  it('is rate limited per IP', async () => {
    const { app } = createTestApp();
    const client = createClient(app);
    await client.post('/api/auth/register', ada);
    for (let i = 0; i < 9; i++) {
      await expectApiError(
        await client.post('/api/auth/register', bob),
        403,
        'REGISTRATION_CLOSED',
      );
    }
    await expectApiError(await client.post('/api/auth/register', bob), 429, 'RATE_LIMITED');
  });
});

describe('POST /api/auth/login', () => {
  async function withAda() {
    const ctx = createTestApp();
    await createClient(ctx.app).post('/api/auth/register', ada);
    return ctx;
  }

  it('signs in with case-insensitive email', async () => {
    const { app } = await withAda();
    const client = createClient(app);
    const res = await client.post('/api/auth/login', { ...ada, email: ' ADA@example.ORG ' });
    expect(res.status).toBe(200);
    expect((await userFrom(res)).email).toBe('ada@example.org');
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });

  it('rejects a wrong password and an unknown email with the same error', async () => {
    const { app } = await withAda();
    await expectApiError(
      await createClient(app).post('/api/auth/login', { ...ada, password: 'wrong password' }),
      401,
      'INVALID_CREDENTIALS',
    );
    await expectApiError(
      await createClient(app).post('/api/auth/login', { ...ada, email: 'nobody@example.org' }),
      401,
      'INVALID_CREDENTIALS',
    );
  });

  it('locks out after 10 failed attempts with Retry-After', async () => {
    const { app } = await withAda();
    const client = createClient(app);
    for (let i = 0; i < 10; i++)
      await client.post('/api/auth/login', { ...ada, password: 'wrong!' });
    const res = await client.post('/api/auth/login', ada);
    await expectApiError(res, 429, 'RATE_LIMITED');
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('creates a separate session per login', async () => {
    const { app, db } = await withAda();
    await createClient(app).post('/api/auth/login', ada);
    expect(db.select().from(sessions).all()).toHaveLength(2);
  });
});

describe('sessions over HTTP', () => {
  it('GET /api/auth/session answers 200 with or without a session', async () => {
    const { app } = createTestApp();
    const client = createClient(app);
    const anonymous = await client.get('/api/auth/session');
    expect(anonymous.status).toBe(200);
    expect(sessionResponseSchema.parse(await anonymous.json())).toEqual({ user: null });

    await client.post('/api/auth/register', ada);
    const signedIn = sessionResponseSchema.parse(
      await (await client.get('/api/auth/session')).json(),
    );
    expect(signedIn.user?.email).toBe('ada@example.org');
  });

  it('GET /api/auth/me requires a session', async () => {
    const { app } = createTestApp();
    await expectApiError(await createClient(app).get('/api/auth/me'), 401, 'UNAUTHORIZED');
  });

  it('logout ends the session and clears the cookie', async () => {
    const { app, db } = createTestApp();
    const client = createClient(app);
    await client.post('/api/auth/register', ada);
    const stolenCookie = [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');

    const res = await client.post('/api/auth/logout');
    expect(res.status).toBe(204);
    expect(client.cookies.size).toBe(0);
    expect(db.select().from(sessions).all()).toHaveLength(0);
    // The old token is useless even if it was copied before logout.
    const replay = await app.request(`${ORIGIN}/api/auth/me`, {
      headers: { cookie: stolenCookie },
    });
    expect(replay.status).toBe(401);
  });

  it('rejects expired sessions', async () => {
    const { app, db } = createTestApp();
    const client = createClient(app);
    await client.post('/api/auth/register', ada);
    db.update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .run();
    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('a deleted user loses access immediately', async () => {
    const { app, db } = createTestApp();
    const client = createClient(app);
    await client.post('/api/auth/register', ada);
    db.delete(users).where(eq(users.email, 'ada@example.org')).run();
    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('uses a Secure __Host- cookie when served over HTTPS', async () => {
    const { app } = createTestApp({ PUBLIC_URL: 'https://hort.example.org' });
    const client = createClient(app, { origin: 'https://hort.example.org' });
    const res = await client.post('/api/auth/register', ada);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^__Host-hort_session=/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/Path=\//);
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });
});

describe('CSRF origin check', () => {
  it('rejects state-changing requests from another origin', async () => {
    const { app } = createTestApp();
    const res = await createClient(app).post('/api/auth/register', ada, {
      origin: 'https://evil.example',
    });
    await expectApiError(res, 403, 'FORBIDDEN');
  });

  it('rejects cross-site requests without Origin (Sec-Fetch-Site)', async () => {
    const { app } = createTestApp();
    const res = await app.request(`${ORIGIN}/api/auth/logout`, {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    await expectApiError(res, 403, 'FORBIDDEN');
  });

  it('allows non-browser clients that send no Origin', async () => {
    const { app } = createTestApp();
    const res = await app.request(`${ORIGIN}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ada),
    });
    expect(res.status).toBe(201);
  });

  it('honors X-Forwarded-* only when TRUST_PROXY is set', async () => {
    const forwarded = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'hort.example.org' };
    const trusted = createTestApp({ TRUST_PROXY: 'true' });
    const ok = await createClient(trusted.app, {
      ...forwarded,
      origin: 'https://hort.example.org',
    }).post('/api/auth/register', ada);
    expect(ok.status).toBe(201);
    expect(ok.headers.get('set-cookie')).toMatch(/^__Host-/);

    const untrusted = createTestApp();
    const res = await createClient(untrusted.app, {
      ...forwarded,
      origin: 'https://hort.example.org',
    }).post('/api/auth/register', ada);
    await expectApiError(res, 403, 'FORBIDDEN');
  });
});

describe('OpenAPI', () => {
  it('documents the auth routes and the session security scheme', async () => {
    const { app } = createTestApp();
    const doc = (await (await app.request('/api/openapi.json')).json()) as {
      paths: Record<string, unknown>;
      components: { securitySchemes: Record<string, unknown> };
    };
    for (const path of [
      '/auth/status',
      '/auth/session',
      '/auth/register',
      '/auth/login',
      '/auth/logout',
      '/auth/me',
    ]) {
      expect(doc.paths).toHaveProperty(path);
    }
    expect(doc.components.securitySchemes).toHaveProperty('session');
  });
});
