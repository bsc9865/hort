import {
  adminUserListSchema,
  adminUserSchema,
  createdLinkSchema,
  inviteListSchema,
  registrationSettingsSchema,
  resetCheckSchema,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

const PASSWORD = 'correct horse';

async function setup() {
  const ctx = createTestApp();
  const admin = createClient(ctx.app);
  await admin.post('/api/auth/register', { email: 'admin@example.org', password: PASSWORD });
  const invite = async (body: Record<string, unknown> = {}) => {
    const res = await admin.post('/api/admin/invites', body);
    expect(res.status).toBe(201);
    const link = createdLinkSchema.parse(await res.json());
    return new URL(link.path, 'http://x').searchParams.get('invite') ?? '';
  };
  /** Registers a new account with an invite token; returns its client. */
  const join = async (email: string, token: string) => {
    const client = createClient(ctx.app);
    const res = await client.post('/api/auth/register', {
      email,
      password: PASSWORD,
      invite: token,
    });
    return { client, res };
  };
  const users = async () =>
    adminUserListSchema.parse(await (await admin.get('/api/admin/users')).json()).items;
  return { ...ctx, admin, invite, join, users };
}

describe('user administration', () => {
  it('invites people while registration is closed; each link works once', async () => {
    const { app, invite, join, admin } = await setup();
    const stranger = createClient(app);
    await expectApiError(
      await stranger.post('/api/auth/register', { email: 'x@example.org', password: PASSWORD }),
      403,
      'REGISTRATION_CLOSED',
    );
    const token = await invite();
    expect(await (await stranger.get(`/api/auth/invites/${token}`)).json()).toEqual({
      valid: true,
    });
    const { res } = await join('bob@example.org', token);
    expect(res.status).toBe(201);
    await expectApiError((await join('carol@example.org', token)).res, 410, 'LINK_INVALID');
    expect(await (await stranger.get(`/api/auth/invites/${token}`)).json()).toEqual({
      valid: false,
    });
    await expectApiError((await join('dave@example.org', 'made-up')).res, 410, 'LINK_INVALID');
    expect(
      inviteListSchema.parse(await (await admin.get('/api/admin/invites')).json()).items,
    ).toEqual([]);
  });

  it('gives invited accounts the chosen role; invites expire and can be revoked', async () => {
    const { invite, join, users, admin } = await setup();
    await join('second-admin@example.org', await invite({ role: 'admin', expiresInDays: 1 }));
    expect((await users()).map((u) => `${u.email}:${u.role}`)).toEqual([
      'admin@example.org:admin',
      'second-admin@example.org:admin',
    ]);
    await invite();
    const [open] = inviteListSchema.parse(
      await (await admin.get('/api/admin/invites')).json(),
    ).items;
    expect(open).toMatchObject({ role: 'user' });
    expect((await admin.delete(`/api/admin/invites/${open?.id ?? ''}`)).status).toBe(204);
    await expectApiError(
      await admin.delete(`/api/admin/invites/${open?.id ?? ''}`),
      404,
      'NOT_FOUND',
    );
    await expectApiError(
      await admin.post('/api/admin/invites', { expiresInDays: 31 }),
      400,
      'VALIDATION_FAILED',
    );
  });

  it('opens and closes registration', async () => {
    const { admin, app } = await setup();
    const res = await admin.put('/api/admin/registration', { open: true });
    expect(registrationSettingsSchema.parse(await res.json())).toEqual({ open: true });
    const visitor = createClient(app);
    expect(
      (await visitor.post('/api/auth/register', { email: 'open@example.org', password: PASSWORD }))
        .status,
    ).toBe(201);
    await admin.put('/api/admin/registration', { open: false });
    expect(
      registrationSettingsSchema.parse(await (await admin.get('/api/admin/registration')).json())
        .open,
    ).toBe(false);
  });

  it('lists accounts with counts and changes roles, keeping one administrator', async () => {
    const { admin, invite, join, users } = await setup();
    const { client: bob } = await join('bob@example.org', await invite());
    await bob.post('/api/bookmarks', { url: 'https://bob.example/' });
    const list = await users();
    expect(list.find((u) => u.email === 'bob@example.org')).toMatchObject({
      role: 'user',
      bookmarks: 1,
      twoFactor: false,
    });
    expect(list[0]?.lastSeenAt).not.toBeNull();
    const adminId = list[0]?.id ?? '';
    const bobId = list[1]?.id ?? '';
    await expectApiError(
      await admin.patch(`/api/admin/users/${adminId}`, { role: 'user' }),
      409,
      'CONFLICT',
    );
    const promoted = adminUserSchema.parse(
      await (await admin.patch(`/api/admin/users/${bobId}`, { role: 'admin' })).json(),
    );
    expect(promoted.role).toBe('admin');
    // Now there is another administrator: stepping down is fine.
    expect((await admin.patch(`/api/admin/users/${adminId}`, { role: 'user' })).status).toBe(200);
  });

  it('deletes accounts with their data, but not your own', async () => {
    const { admin, invite, join, users, app } = await setup();
    const { client: bob } = await join('bob@example.org', await invite());
    await bob.post('/api/bookmarks', { url: 'https://bob.example/' });
    const [me, other] = await users();
    await expectApiError(await admin.delete(`/api/admin/users/${me?.id ?? ''}`), 409, 'CONFLICT');
    expect((await admin.delete(`/api/admin/users/${other?.id ?? ''}`)).status).toBe(204);
    expect((await users()).map((u) => u.email)).toEqual(['admin@example.org']);
    expect((await bob.get('/api/auth/me')).status).toBe(401);
    const again = createClient(app);
    await expectApiError(
      await again.post('/api/auth/login', { email: 'bob@example.org', password: PASSWORD }),
      401,
      'INVALID_CREDENTIALS',
    );
  });

  it('resets a forgotten password with a single-use link and ends all sessions', async () => {
    const { admin, invite, join, users, app } = await setup();
    const { client: bob } = await join('bob@example.org', await invite());
    const bobId = (await users())[1]?.id ?? '';
    const link = createdLinkSchema.parse(
      await (await admin.post(`/api/admin/users/${bobId}/reset-link`, {})).json(),
    );
    const token = new URL(link.path, 'http://x').searchParams.get('token') ?? '';
    const visitor = createClient(app);
    expect(
      resetCheckSchema.parse(await (await visitor.get(`/api/auth/reset/${token}`)).json()),
    ).toEqual({
      valid: true,
      email: 'bob@example.org',
    });
    await expectApiError(
      await visitor.post('/api/auth/reset-password', { token, password: 'short' }),
      400,
      'VALIDATION_FAILED',
    );
    expect(
      (await visitor.post('/api/auth/reset-password', { token, password: 'brand new secret' }))
        .status,
    ).toBe(204);
    expect((await bob.get('/api/auth/me')).status).toBe(401);
    expect(
      (
        await visitor.post('/api/auth/login', {
          email: 'bob@example.org',
          password: 'brand new secret',
        })
      ).status,
    ).toBe(200);
    await expectApiError(
      await visitor.post('/api/auth/reset-password', { token, password: 'another secret!' }),
      410,
      'LINK_INVALID',
    );
    // An invite token is no reset token.
    const inviteToken = await invite();
    await expectApiError(
      await visitor.post('/api/auth/reset-password', {
        token: inviteToken,
        password: 'another secret!',
      }),
      410,
      'LINK_INVALID',
    );
  });

  it('is only for administrators with a session', async () => {
    const { admin, invite, join, app } = await setup();
    const { client: bob } = await join('bob@example.org', await invite());
    for (const path of ['/api/admin/users', '/api/admin/invites', '/api/admin/registration']) {
      await expectApiError(await bob.get(path), 403, 'FORBIDDEN');
    }
    await expectApiError(await bob.post('/api/admin/invites', {}), 403, 'FORBIDDEN');
    const token = (
      (await (await admin.post('/api/tokens', { name: 'x' })).json()) as { token: string }
    ).token;
    const script = createClient(app, { authorization: `Bearer ${token}` });
    await expectApiError(await script.get('/api/admin/users'), 403, 'FORBIDDEN');
  });
});
