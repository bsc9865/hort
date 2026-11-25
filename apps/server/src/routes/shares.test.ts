import { bookmarks, eq, shares } from '@hort/db';
import {
  bookmarkSchema,
  collectionSummarySchema,
  dashboardGroupSchema,
  dashboardTabSchema,
  publicShareSchema,
  shareListResponseSchema,
  shareSchema,
  unlockShareResponseSchema,
  type PublicShare,
} from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const collection = async (name: string, parentId?: string) =>
    collectionSummarySchema.parse(
      await (
        await client.post('/api/collections', { name, ...(parentId ? { parentId } : {}) })
      ).json(),
    );
  const save = async (title: string, extra: Record<string, unknown> = {}) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', {
          url: `https://${title.toLowerCase().replaceAll(' ', '-')}.example/`,
          title,
          ...extra,
        })
      ).json(),
    );
  const share = async (body: Record<string, unknown>) => {
    const res = await client.post('/api/shares', body);
    expect(res.status).toBe(201);
    return shareSchema.parse(await res.json());
  };
  /** A visitor: no cookies at all. */
  const visitor = createClient(ctx.app);
  const open = async (token: string, access?: string): Promise<PublicShare> => {
    const res = await visitor.get(
      `/api/public/shares/${token}${access ? `?access=${encodeURIComponent(access)}` : ''}`,
    );
    expect(res.status).toBe(200);
    return publicShareSchema.parse(await res.json());
  };
  return { ...ctx, client, collection, save, share, visitor, open };
}

describe('sharing a collection', () => {
  it('shows the collection and its sub-collections to visitors, nothing private', async () => {
    const { collection, save, share, client, visitor } = await setup();
    const radio = await collection('Radio');
    const antennas = await collection('Antennas', radio.id);
    const other = await collection('Private');
    await save('Shortwave', { collectionIds: [radio.id], note: 'secret note', tags: ['dx'] });
    await save('Dipole', { collectionIds: [antennas.id] });
    await save('Hidden', { collectionIds: [other.id] });
    const trashed = await save('Gone', { collectionIds: [radio.id] });
    await client.delete(`/api/bookmarks/${trashed.id}`);

    const created = await share({ kind: 'collection', targetId: radio.id });
    expect(created).toMatchObject({
      targetName: 'Radio',
      hasPassword: false,
      includeSubcollections: true,
      includeNotesAndTags: false,
      viewCount: 0,
    });
    const res = await visitor.get(`/api/public/shares/${created.token}`);
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const content = publicShareSchema.parse(await res.json());
    expect(content.kind).toBe('collection');
    if (content.kind !== 'collection') return;
    expect(content.title).toBe('Radio');
    expect(content.sections.map((s) => [s.path, s.links.map((l) => l.title)])).toEqual([
      ['', ['Shortwave']],
      ['Antennas', ['Dipole']],
    ]);
    const body = JSON.stringify(content);
    for (const secret of ['secret note', 'dx', 'Hidden', 'Gone', 'ada@example.org']) {
      expect(body).not.toContain(secret);
    }
    expect(body).not.toMatch(/"id"/);

    const listed = shareListResponseSchema.parse(await (await client.get('/api/shares')).json());
    expect(listed.items[0]?.viewCount).toBe(1);
    expect(listed.items[0]?.lastViewedAt).not.toBeNull();
  });

  it('can leave out sub-collections and include notes and tags', async () => {
    const { collection, save, share, open } = await setup();
    const radio = await collection('Radio');
    const sub = await collection('Sub', radio.id);
    await save('Top', { collectionIds: [radio.id], note: 'shared note', tags: ['b', 'a'] });
    await save('Below', { collectionIds: [sub.id] });
    const { token } = await share({
      kind: 'collection',
      targetId: radio.id,
      includeSubcollections: false,
      includeNotesAndTags: true,
    });
    const content = await open(token);
    if (content.kind !== 'collection') throw new Error('expected a collection');
    expect(content.sections).toHaveLength(1);
    expect(content.sections[0]?.links[0]).toMatchObject({ note: 'shared note', tags: ['a', 'b'] });
  });
});

describe('sharing a cockpit tab', () => {
  it('shows groups in their columns with active links only', async () => {
    const { client, share, open, save } = await setup();
    const tab = dashboardTabSchema.parse(
      await (await client.post('/api/dashboard/tabs', { name: 'Daily', columns: 2 })).json(),
    );
    const group = dashboardGroupSchema.parse(
      await (
        await client.post('/api/dashboard/groups', { tabId: tab.id, name: 'News', column: 2 })
      ).json(),
    );
    await client.post('/api/dashboard/items', {
      groupId: group.id,
      url: 'https://news.example/',
      title: 'News site',
    });
    const catalogued = await save('Rare');
    await client.post('/api/dashboard/items', { groupId: group.id, bookmarkId: catalogued.id });
    await client.patch(`/api/bookmarks/${catalogued.id}`, { status: 'catalog' });

    const content = await open((await share({ kind: 'tab', targetId: tab.id })).token);
    expect(content).toMatchObject({
      kind: 'tab',
      title: 'Daily',
      columns: 2,
      groups: [{ name: 'News', column: 2, links: [{ title: 'News site' }] }],
    });
  });
});

describe('password, expiry and revoking', () => {
  it('asks for the password and opens with a signed grant', async () => {
    const { collection, share, visitor, open, client } = await setup();
    const box = await collection('Box');
    const created = await share({ kind: 'collection', targetId: box.id, password: 'open sesame' });
    expect(created.hasPassword).toBe(true);
    await expectApiError(
      await visitor.get(`/api/public/shares/${created.token}`),
      401,
      'PASSWORD_REQUIRED',
    );
    const unlockUrl = `/api/public/shares/${created.token}/unlock`;
    await expectApiError(
      await visitor.post(unlockUrl, { password: 'wrong' }),
      401,
      'INVALID_CREDENTIALS',
    );
    const grant = unlockShareResponseSchema.parse(
      await (await visitor.post(unlockUrl, { password: 'open sesame' })).json(),
    );
    expect((await open(created.token, grant.access)).title).toBe('Box');
    await expectApiError(
      await visitor.get(
        `/api/public/shares/${created.token}?access=${grant.access.slice(0, -2)}xx`,
      ),
      401,
      'PASSWORD_REQUIRED',
    );

    // A new password ends open grants.
    await client.patch(`/api/shares/${created.id}`, { password: 'new secret' });
    await expectApiError(
      await visitor.get(`/api/public/shares/${created.token}?access=${grant.access}`),
      401,
      'PASSWORD_REQUIRED',
    );
    // Removing the password opens the link.
    await client.patch(`/api/shares/${created.id}`, { password: null });
    expect((await open(created.token)).title).toBe('Box');
  });

  it('limits password attempts', async () => {
    const { collection, share, visitor } = await setup();
    const box = await collection('Box');
    const { token } = await share({
      kind: 'collection',
      targetId: box.id,
      password: 'open sesame',
    });
    for (let i = 0; i < 10; i += 1) {
      await visitor.post(`/api/public/shares/${token}/unlock`, { password: 'nope' });
    }
    await expectApiError(
      await visitor.post(`/api/public/shares/${token}/unlock`, { password: 'open sesame' }),
      429,
      'RATE_LIMITED',
    );
  });

  it('answers 404 for expired, revoked and deleted targets alike', async () => {
    const { collection, share, visitor, client, db } = await setup();
    const box = await collection('Box');
    const expiring = await share({ kind: 'collection', targetId: box.id, expiresInDays: 7 });
    expect(expiring.expiresAt).not.toBeNull();
    db.update(shares)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(shares.id, expiring.id))
      .run();
    await expectApiError(
      await visitor.get(`/api/public/shares/${expiring.token}`),
      404,
      'NOT_FOUND',
    );

    const revoked = await share({ kind: 'collection', targetId: box.id });
    expect((await client.delete(`/api/shares/${revoked.id}`)).status).toBe(204);
    await expectApiError(
      await visitor.get(`/api/public/shares/${revoked.token}`),
      404,
      'NOT_FOUND',
    );

    const gone = await share({ kind: 'collection', targetId: box.id });
    await client.delete(`/api/collections/${box.id}`);
    await expectApiError(await visitor.get(`/api/public/shares/${gone.token}`), 404, 'NOT_FOUND');
    expect(
      shareListResponseSchema.parse(await (await client.get('/api/shares')).json()).items,
    ).toEqual([]);
  });
});

describe('ownership', () => {
  it('only shares and manages your own collections and tabs', async () => {
    const { collection, share, app, db, client } = await setup();
    const mine = await collection('Mine');
    const created = await share({ kind: 'collection', targetId: mine.id });
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(
      await bob.post('/api/shares', { kind: 'collection', targetId: mine.id }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await bob.post('/api/shares', { kind: 'tab', targetId: mine.id }),
      400,
      'VALIDATION_FAILED',
    );
    expect(
      shareListResponseSchema.parse(await (await bob.get('/api/shares')).json()).items,
    ).toEqual([]);
    await expectApiError(await bob.delete(`/api/shares/${created.id}`), 404, 'NOT_FOUND');
    await expectApiError(
      await bob.patch(`/api/shares/${created.id}`, { includeNotesAndTags: true }),
      404,
      'NOT_FOUND',
    );
    const filtered = shareListResponseSchema.parse(
      await (await client.get(`/api/shares?kind=collection&targetId=${mine.id}`)).json(),
    );
    expect(filtered.items.map((s) => s.id)).toEqual([created.id]);
  });
});

describe('favicons of shared links', () => {
  it('serves only favicons of links in the share', async () => {
    const { collection, save, share, visitor, open, services, db } = await setup();
    const box = await collection('Box');
    const other = await collection('Other');
    const icon = services.assets.save(PNG, 'image/png');
    const inside = await save('Inside', { collectionIds: [box.id] });
    const outside = await save('Outside', { collectionIds: [other.id] });
    const otherIcon = services.assets.save(Buffer.concat([PNG, Buffer.from([0])]), 'image/png');
    db.update(bookmarks).set({ faviconAssetId: icon.id }).where(eq(bookmarks.id, inside.id)).run();
    db.update(bookmarks)
      .set({ faviconAssetId: otherIcon.id })
      .where(eq(bookmarks.id, outside.id))
      .run();

    const { token } = await share({ kind: 'collection', targetId: box.id });
    const content = await open(token);
    if (content.kind !== 'collection') throw new Error('expected a collection');
    const faviconUrl = content.sections[0]?.links[0]?.faviconUrl ?? '';
    expect(faviconUrl).toBe(`/api/public/shares/${token}/assets/${icon.id}`);
    const res = await visitor.get(faviconUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    await expectApiError(
      await visitor.get(`/api/public/shares/${token}/assets/${otherIcon.id}`),
      404,
      'NOT_FOUND',
    );
  });
});
