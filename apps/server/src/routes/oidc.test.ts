import { users, userIdentities } from '@hort/db';
import { authStatusSchema, oidcSettingsSchema } from '@hort/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { startFakeOidc } from '../test/fake-oidc.js';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

const providers: { close: () => Promise<void> }[] = [];
afterEach(async () => {
  for (const p of providers.splice(0)) await p.close();
});

async function setup() {
  const ctx = createTestApp();
  const idp = await startFakeOidc('hort', 'secret');
  providers.push(idp);
  const admin = createClient(ctx.app);
  await admin.post('/api/auth/register', { email: 'admin@example.org', password: 'correct horse' });
  const settings = {
    enabled: true,
    issuer: idp.issuer,
    clientId: 'hort',
    clientSecret: 'secret',
    buttonLabel: 'Firma',
    scopes: 'email profile',
    ssoOnly: false,
  };
  const saved = oidcSettingsSchema.parse(
    await (await admin.put('/api/admin/oidc', settings)).json(),
  );
  /** A browser that signs in through the provider as `user`. */
  const ssoLogin = async (user: Parameters<typeof idp.issueCode>[1], query = '') => {
    const browser = createClient(ctx.app);
    const start = await browser.get(`/api/auth/oidc/login${query}`);
    expect(start.status).toBe(302);
    const back = idp.issueCode(start.headers.get('location') ?? '', user);
    const done = await browser.get(back);
    return { browser, location: done.headers.get('location') ?? '' };
  };
  return { ...ctx, idp, admin, saved, settings, ssoLogin };
}

describe('single sign-on (OIDC)', () => {
  it('signs existing accounts in by verified e-mail and keeps them linked by subject', async () => {
    const { admin, saved, ssoLogin, db, app } = await setup();
    expect(saved).toMatchObject({
      hasClientSecret: true,
      redirectUri: `${ORIGIN}/api/auth/oidc/callback`,
    });
    expect(JSON.stringify(saved)).not.toContain('secret"');
    expect(
      authStatusSchema.parse(await (await createClient(app).get('/api/auth/status')).json()),
    ).toMatchObject({ ssoLabel: 'Firma', ssoOnly: false });
    expect(await (await admin.post('/api/admin/oidc/test')).json()).toMatchObject({ ok: true });

    setRegistrationOpen(db, true);
    await createClient(app).post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });

    const first = await ssoLogin(
      { sub: 'ada-1', email: 'Ada@Example.org', email_verified: true },
      '?redirect=%2Flibrary',
    );
    expect(first.location).toBe('/library');
    expect(await (await first.browser.get('/api/auth/me')).json()).toMatchObject({
      user: { email: 'ada@example.org' },
    });
    expect(db.select().from(userIdentities).all()).toHaveLength(1);

    // The address changed at the provider: the linked subject still finds the account.
    const again = await ssoLogin({ sub: 'ada-1', email: 'ada.lovelace@example.org' });
    expect(await (await again.browser.get('/api/auth/me')).json()).toMatchObject({
      user: { email: 'ada@example.org' },
    });
  });

  it('creates accounts only from an invite and refuses unknown or unverified addresses', async () => {
    const { admin, ssoLogin, db } = await setup();
    expect(
      (await ssoLogin({ sub: 'x', email: 'stranger@example.org', email_verified: true })).location,
    ).toBe('/login?sso=no_account');
    expect(
      (await ssoLogin({ sub: 'y', email: 'admin@example.org', email_verified: false })).location,
    ).toBe('/login?sso=unverified');
    expect((await ssoLogin({ sub: 'z' })).location).toBe('/login?sso=unverified');

    const invite = (await (await admin.post('/api/admin/invites', { role: 'user' })).json()) as {
      path: string;
    };
    const token = new URL(invite.path, ORIGIN).searchParams.get('invite') ?? '';
    const joined = await ssoLogin(
      { sub: 'bob-1', email: 'bob@example.org', email_verified: true },
      `?invite=${token}`,
    );
    expect(joined.location).toBe('/');
    expect(
      db
        .select()
        .from(users)
        .all()
        .map((u) => [u.email, u.role]),
    ).toContainEqual(['bob@example.org', 'user']);
    // Single use.
    expect(
      (
        await ssoLogin(
          { sub: 'eve-1', email: 'eve@example.org', email_verified: true },
          `?invite=${token}`,
        )
      ).location,
    ).toBe('/login?sso=invite_invalid');
  });

  it('rejects a callback without the starting browser, and keeps redirects inside Hort', async () => {
    const { app, idp, ssoLogin } = await setup();
    const browser = createClient(app);
    const start = await browser.get('/api/auth/oidc/login');
    const back = idp.issueCode(start.headers.get('location') ?? '', {
      sub: 'admin-1',
      email: 'admin@example.org',
      email_verified: true,
    });
    // Another browser (no state cookie) cannot finish someone else's sign-in.
    expect((await createClient(app).get(back)).headers.get('location')).toBe('/login?sso=failed');
    expect(
      (
        await ssoLogin(
          { sub: 'admin-1', email: 'admin@example.org', email_verified: true },
          '?redirect=%2F%2Fevil.example',
        )
      ).location,
    ).toBe('/');
  });

  it('"only single sign-on" turns passwords off for everyone but administrators', async () => {
    const { admin, settings, db, app } = await setup();
    setRegistrationOpen(db, true);
    await createClient(app).post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    await admin.put('/api/admin/oidc', { ...settings, clientSecret: undefined, ssoOnly: true });

    await expectApiError(
      await createClient(app).post('/api/auth/login', {
        email: 'ada@example.org',
        password: 'correct horse',
      }),
      403,
      'SSO_REQUIRED',
    );
    expect(
      (
        await createClient(app).post('/api/auth/login', {
          email: 'admin@example.org',
          password: 'correct horse',
        })
      ).status,
    ).toBe(200);
    await expectApiError(
      await createClient(app).post('/api/auth/register', {
        email: 'new@example.org',
        password: 'correct horse',
      }),
      403,
      'SSO_REQUIRED',
    );
    expect(
      authStatusSchema.parse(await (await createClient(app).get('/api/auth/status')).json())
        .ssoOnly,
    ).toBe(true);
  });
});
