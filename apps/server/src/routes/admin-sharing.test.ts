import { describe, expect, it } from 'vitest';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

describe('public links and feeds switch (ADR 0082)', () => {
  it('stops new links and feeds, hides existing ones and brings them back', async () => {
    const { app } = createTestApp();
    const admin = createClient(app);
    await admin.post('/api/auth/register', {
      email: 'admin@example.org',
      password: 'correct horse',
    });
    const { id: collectionId } = (await (
      await admin.post('/api/collections', { name: 'Reading' })
    ).json()) as { id: string };
    const share = (await (
      await admin.post('/api/shares', { kind: 'collection', targetId: collectionId })
    ).json()) as { token: string };
    const feed = (await (await admin.put(`/api/collections/${collectionId}/feed`)).json()) as {
      url: string;
    };
    const anonymous = createClient(app);
    const publicShare = () => anonymous.get(`/api/public/shares/${share.token}`);
    const publicFeed = () => anonymous.get(new URL(feed.url, ORIGIN).pathname);
    expect((await publicShare()).status).toBe(200);
    expect((await publicFeed()).status).toBe(200);

    expect(await (await admin.get('/api/admin/sharing')).json()).toEqual({
      publicLinks: true,
      publicFeeds: true,
    });
    await admin.put('/api/admin/sharing', { publicLinks: false, publicFeeds: false });
    expect(await (await anonymous.get('/api/auth/status')).json()).toMatchObject({
      publicLinks: false,
      publicFeeds: false,
    });
    expect((await publicShare()).status).toBe(404);
    expect((await publicFeed()).status).toBe(404);
    await expectApiError(
      await admin.post('/api/shares', { kind: 'collection', targetId: collectionId }),
      403,
      'SHARING_DISABLED',
    );
    await expectApiError(
      await admin.put(`/api/collections/${collectionId}/feed`),
      403,
      'SHARING_DISABLED',
    );

    await admin.put('/api/admin/sharing', { publicLinks: true, publicFeeds: true });
    expect((await publicShare()).status).toBe(200);
    expect((await publicFeed()).status).toBe(200);
  });

  it('is for administrators only', async () => {
    const { app } = createTestApp();
    const admin = createClient(app);
    await admin.post('/api/auth/register', {
      email: 'admin@example.org',
      password: 'correct horse',
    });
    const { path } = (await (await admin.post('/api/admin/invites', { role: 'user' })).json()) as {
      path: string;
    };
    const user = createClient(app);
    await user.post('/api/auth/register', {
      email: 'user@example.org',
      password: 'correct horse',
      invite: new URL(path, ORIGIN).searchParams.get('invite'),
    });
    await expectApiError(
      await user.put('/api/admin/sharing', { publicLinks: false, publicFeeds: false }),
      403,
      'FORBIDDEN',
    );
  });
});
