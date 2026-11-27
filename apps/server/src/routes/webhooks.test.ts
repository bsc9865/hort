import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { eq, jobs, webhookDeliveries, webhooks } from '@hort/db';
import {
  bookmarkSchema,
  webhookDeliveryListSchema,
  webhookDeliverySchema,
  webhookSchema,
  webhookWithSecretSchema,
} from '@hort/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { onlyLoopbackV4 } from '../test/http-fixture.js';
import { deliver, DELIVERIES_KEPT, WEBHOOK_DELIVERY } from '../webhooks/service.js';

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}

/** A webhook receiver on 127.0.0.1; `status` decides its answer. */
async function receiver(status: () => number = () => 204) {
  const received: Received[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(status()).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => server.close());
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { url: `http://127.0.0.1:${String(port)}/hook`, received };
}

async function setup() {
  const ctx = createTestApp();
  const client = createClient(ctx.app);
  await client.post('/api/auth/register', { email: 'ada@example.org', password: 'correct horse' });
  const create = async (body: Record<string, unknown>) => {
    const res = await client.post('/api/webhooks', { name: 'Test', ...body });
    expect(res.status).toBe(201);
    return webhookWithSecretSchema.parse(await res.json());
  };
  const save = async (title: string) =>
    bookmarkSchema.parse(
      await (
        await client.post('/api/bookmarks', { url: `https://${title}.example/`, title })
      ).json(),
    );
  /** Runs queued jobs until nothing is due. */
  const flush = async () => {
    while ((await ctx.services.worker.runDue()) > 0) {
      // keep going
    }
  };
  const deliveries = async (id: string) =>
    webhookDeliveryListSchema.parse(
      await (await client.get(`/api/webhooks/${id}/deliveries`)).json(),
    ).items;
  return { ...ctx, client, create, save, flush, deliveries };
}

const verify = (secret: string, { headers, body }: Received) => {
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(headers['hort-signature']));
  if (!match) return false;
  const expected = createHmac('sha256', secret)
    .update(`${match[1] ?? ''}.${body}`)
    .digest('hex');
  return expected === match[2];
};

describe('webhooks', () => {
  it('manages webhooks; the secret is shown on creation and when replaced only', async () => {
    const { client, create } = await setup();
    const hook = await create({
      url: 'https://hooks.example.org/x',
      events: ['bookmark.created', 'bookmark.created'],
    });
    expect(hook).toMatchObject({ events: ['bookmark.created'], enabled: true, lastStatus: null });
    expect(hook.secret).toMatch(/^whsec_/);
    const list = await (await client.get('/api/webhooks')).text();
    expect(list).not.toContain(hook.secret);
    const changed = webhookSchema.parse(
      await (
        await client.patch(`/api/webhooks/${hook.id}`, { name: 'Renamed', enabled: false })
      ).json(),
    );
    expect(changed).toMatchObject({ name: 'Renamed', enabled: false });
    const rotated = webhookWithSecretSchema.parse(
      await (await client.post(`/api/webhooks/${hook.id}/secret`, {})).json(),
    );
    expect(rotated.secret).not.toBe(hook.secret);
    await expectApiError(
      await client.post('/api/webhooks', {
        name: 'x',
        url: 'ftp://x.example/',
        events: ['bookmark.created'],
      }),
      400,
      'VALIDATION_FAILED',
    );
    await expectApiError(
      await client.post('/api/webhooks', { name: 'x', url: 'https://x.example/', events: [] }),
      400,
      'VALIDATION_FAILED',
    );
    expect((await client.delete(`/api/webhooks/${hook.id}`)).status).toBe(204);
    await expectApiError(await client.get(`/api/webhooks/${hook.id}/deliveries`), 404, 'NOT_FOUND');
  });

  it('delivers signed created, updated and deleted events', async () => {
    const { client, create, save, flush } = await setup();
    const target = await receiver();
    const hook = await create({
      url: target.url,
      events: ['bookmark.created', 'bookmark.updated', 'bookmark.deleted'],
    });
    const bookmark = await save('one');
    await client.patch(`/api/bookmarks/${bookmark.id}`, { title: 'Renamed', tags: ['x'] });
    await client.delete(`/api/bookmarks/${bookmark.id}`);
    await client.delete(`/api/trash/${bookmark.id}`);
    await flush();

    const bodies = target.received.map(
      (r) =>
        JSON.parse(r.body) as {
          id: string;
          event: string;
          data: { bookmark: { id: string; title: string; tags?: string[]; status?: string } };
        },
    );
    expect(bodies.map((b) => b.event)).toEqual([
      'bookmark.created',
      'bookmark.updated',
      'bookmark.updated',
      'bookmark.deleted',
    ]);
    expect(bodies[1]?.data.bookmark).toMatchObject({ title: 'Renamed', tags: ['x'] });
    expect(bodies[2]?.data.bookmark.status).toBe('trashed');
    expect(bodies[3]?.data.bookmark).toEqual({
      id: bookmark.id,
      url: 'https://one.example/',
      title: 'Renamed',
    });
    for (const request of target.received) {
      expect(verify(hook.secret, request)).toBe(true);
      expect(request.headers['content-type']).toBe('application/json');
      const sent = JSON.parse(request.body) as { id: string; event: string };
      expect(request.headers['hort-event']).toBe(sent.event);
      expect(request.headers['hort-delivery']).toBe(sent.id);
    }
    const state = webhookSchema.parse(
      ((await (await client.get('/api/webhooks')).json()) as { items: unknown[] }).items[0],
    );
    expect(state).toMatchObject({ lastStatus: 'ok', consecutiveFailures: 0 });
  });

  it('only sends subscribed events and queues nothing without webhooks', async () => {
    const { create, save, flush, db, client } = await setup();
    await save('before');
    expect(db.select().from(jobs).where(eq(jobs.type, WEBHOOK_DELIVERY)).all()).toEqual([]);
    const target = await receiver();
    await create({ url: target.url, events: ['bookmark.deleted'] });
    const bookmark = await save('ignored');
    await client.patch(`/api/bookmarks/${bookmark.id}`, { title: 'x' });
    await flush();
    expect(target.received).toEqual([]);
  });

  it('covers bulk changes, emptying the trash and batch saves', async () => {
    const { client, create, save, flush } = await setup();
    const target = await receiver();
    await create({
      url: target.url,
      events: ['bookmark.created', 'bookmark.updated', 'bookmark.deleted'],
    });
    const a = await save('a');
    const b = await save('b');
    await client.post('/api/bookmarks/bulk', { ids: [a.id, b.id], action: { type: 'trash' } });
    await client.post('/api/bookmarks/bulk', { ids: [a.id], action: { type: 'deleteForever' } });
    await client.delete('/api/trash');
    await client.post('/api/bookmarks/batch', { items: [{ url: 'https://c.example/' }] });
    await flush();
    const events = target.received.map((r) => {
      const body = JSON.parse(r.body) as { event: string; data: { bookmark: { id: string } } };
      return `${body.event}:${body.data.bookmark.id === a.id ? 'a' : body.data.bookmark.id === b.id ? 'b' : 'c'}`;
    });
    expect(events.sort()).toEqual(
      [
        'bookmark.created:a',
        'bookmark.created:b',
        'bookmark.updated:a',
        'bookmark.updated:b',
        'bookmark.deleted:a',
        'bookmark.deleted:b',
        'bookmark.created:c',
      ].sort(),
    );
  });

  it('retries failures, records them and turns off after too many in a row', async () => {
    const { create, save, db, client, deliveries } = await setup();
    let answer = 500;
    const target = await receiver(() => answer);
    const hook = await create({ url: target.url, events: ['bookmark.created'] });
    await save('x');
    const [delivery] = await deliveries(hook.id);
    const id = delivery?.id ?? '';
    await expect(
      deliver(db, id, { isLastAttempt: false, isAllowedAddress: onlyLoopbackV4 }),
    ).rejects.toThrow('HTTP 500');
    expect((await deliveries(hook.id))[0]).toMatchObject({
      status: 'pending',
      attempts: 1,
      httpStatus: 500,
    });
    await deliver(db, id, { isLastAttempt: true, isAllowedAddress: onlyLoopbackV4 });
    expect((await deliveries(hook.id))[0]).toMatchObject({
      status: 'failed',
      attempts: 2,
      error: 'HTTP 500',
    });

    // The limit is reached: the webhook turns itself off.
    db.update(webhooks).set({ consecutiveFailures: 14 }).where(eq(webhooks.id, hook.id)).run();
    await save('y');
    const next = (await deliveries(hook.id))[0]?.id ?? '';
    await deliver(db, next, { isLastAttempt: true, isAllowedAddress: onlyLoopbackV4 });
    const off = webhookSchema.parse(
      ((await (await client.get('/api/webhooks')).json()) as { items: unknown[] }).items[0],
    );
    expect(off).toMatchObject({
      enabled: false,
      disabledReason: 'failures',
      consecutiveFailures: 15,
    });
    // Turning it on again resets the counter; a success keeps it at zero.
    await client.patch(`/api/webhooks/${hook.id}`, { enabled: true });
    answer = 200;
    await save('z');
    await deliver(db, (await deliveries(hook.id))[0]?.id ?? '', {
      isLastAttempt: false,
      isAllowedAddress: onlyLoopbackV4,
    });
    expect((await deliveries(hook.id))[0]?.status).toBe('ok');
  });

  it('does not reach private addresses and does not follow redirects', async () => {
    const { create, save, db, deliveries } = await setup();
    const hook = await create({ url: 'http://10.0.0.1/hook', events: ['bookmark.created'] });
    await save('x');
    await deliver(db, (await deliveries(hook.id))[0]?.id ?? '', {
      isLastAttempt: true,
      isAllowedAddress: onlyLoopbackV4,
    });
    expect((await deliveries(hook.id))[0]).toMatchObject({ status: 'failed', httpStatus: null });
    expect((await deliveries(hook.id))[0]?.error).toMatch(/blocked/);

    const redirect = await receiver(() => 302);
    const other = await create({ url: redirect.url, events: ['bookmark.created'] });
    await save('y');
    // The 302 has no Location, so it counts as an unsuccessful answer.
    await deliver(db, (await deliveries(other.id))[0]?.id ?? '', {
      isLastAttempt: true,
      isAllowedAddress: onlyLoopbackV4,
    });
    expect((await deliveries(other.id))[0]?.status).toBe('failed');
  });

  it('sends test pings and keeps only the newest deliveries', async () => {
    const { client, create, flush, db, deliveries } = await setup();
    const target = await receiver();
    const hook = await create({ url: target.url, events: ['bookmark.created'] });
    const ping = webhookDeliverySchema.parse(
      await (await client.post(`/api/webhooks/${hook.id}/test`, {})).json(),
    );
    expect(ping).toMatchObject({ event: 'ping', status: 'pending' });
    await flush();
    expect(JSON.parse(target.received[0]?.body ?? '{}')).toMatchObject({
      event: 'ping',
      data: { webhook: { id: hook.id } },
    });
    expect((await deliveries(hook.id))[0]?.status).toBe('ok');
    for (let i = 0; i < DELIVERIES_KEPT + 5; i++)
      await client.post(`/api/webhooks/${hook.id}/test`, {});
    expect(
      db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookId, hook.id)).all(),
    ).toHaveLength(DELIVERIES_KEPT);
  });

  it("never shows or changes other users' webhooks", async () => {
    const { app, db, create } = await setup();
    const hook = await create({ url: 'https://hooks.example.org/', events: ['bookmark.created'] });
    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    expect(((await (await bob.get('/api/webhooks')).json()) as { items: unknown[] }).items).toEqual(
      [],
    );
    await expectApiError(
      await bob.patch(`/api/webhooks/${hook.id}`, { enabled: false }),
      404,
      'NOT_FOUND',
    );
    await expectApiError(await bob.post(`/api/webhooks/${hook.id}/test`, {}), 404, 'NOT_FOUND');
    await expectApiError(await bob.delete(`/api/webhooks/${hook.id}`), 404, 'NOT_FOUND');
  });
});
