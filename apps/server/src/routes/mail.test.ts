import { users } from '@hort/db';
import { authStatusSchema, mailSettingsSchema, mailTestResultSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { sendDueDigests } from '../mail/digest.js';
import { ORIGIN, createClient, createTestApp, expectApiError } from '../test/harness.js';

const smtp = (overrides: Record<string, unknown> = {}) => ({
  enabled: true,
  host: 'smtp.example.org',
  port: 587,
  security: 'starttls',
  username: 'hort',
  password: 'secret-pass',
  from: 'Hort <hort@example.org>',
  ...overrides,
});

async function setup(env: Record<string, string> = {}) {
  const ctx = createTestApp(env);
  const admin = createClient(ctx.app);
  await admin.post('/api/auth/register', { email: 'admin@example.org', password: 'correct horse' });
  return { ...ctx, admin };
}

describe('e-mail', () => {
  it('lets the admin set up SMTP, keeps the password secret and sends a test mail', async () => {
    const { admin, mails, app, db } = await setup();
    await expectApiError(
      await admin.put('/api/admin/mail', smtp({ host: '' })),
      400,
      'VALIDATION_FAILED',
    );
    const saved = mailSettingsSchema.parse(
      await (await admin.put('/api/admin/mail', smtp())).json(),
    );
    expect(saved).toMatchObject({ enabled: true, hasPassword: true });
    expect(JSON.stringify(saved)).not.toContain('secret-pass');
    const test = mailTestResultSchema.parse(
      await (await admin.post('/api/admin/mail/test')).json(),
    );
    expect(test).toEqual({ ok: true, error: null, to: 'admin@example.org' });
    expect(mails.at(-1)).toMatchObject({ to: 'admin@example.org', subject: 'Hort: test mail' });
    expect(
      authStatusSchema.parse(await (await admin.get('/api/auth/status')).json()).mailEnabled,
    ).toBe(true);

    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await bob.get('/api/admin/mail'), 403, 'FORBIDDEN');
  });

  it('mails a reset link without revealing which addresses exist', async () => {
    const { admin, mails, app } = await setup({ PUBLIC_URL: ORIGIN });
    const anonymous = createClient(app);
    const forgot = (email: string) => anonymous.post('/api/auth/forgot-password', { email });
    // Not set up: nothing is sent, same answer.
    expect((await forgot('admin@example.org')).status).toBe(202);
    expect(mails).toHaveLength(0);
    await admin.put('/api/admin/mail', smtp());
    expect((await forgot('nobody@example.org')).status).toBe(202);
    expect(mails).toHaveLength(0);
    expect((await forgot('Admin@Example.org')).status).toBe(202);
    const mail = mails.at(-1);
    expect(mail?.to).toBe('admin@example.org');
    const link = /http:\/\/localhost\/reset-password\?token=([\w-]+)/.exec(mail?.text ?? '');
    expect(link).not.toBeNull();
    // The link sets a new password.
    const res = await anonymous.post('/api/auth/reset-password', {
      token: link?.[1],
      password: 'a brand new password',
    });
    expect(res.status).toBeLessThan(300);
    expect(
      (
        await anonymous.post('/api/auth/login', {
          email: 'admin@example.org',
          password: 'a brand new password',
        })
      ).status,
    ).toBe(200);
  });

  it('sends daily or weekly digests only when there is something to report', async () => {
    const { admin, mails, db, logError } = await setup({ PUBLIC_URL: ORIGIN });
    await admin.put('/api/admin/mail', smtp());
    await admin.patch('/api/settings', { mailDigest: 'daily' });
    const logger = { info: () => undefined, error: logError };
    const origin = ORIGIN;
    // Nothing due: no mail.
    expect(
      await sendDueDigests(db, (_s, m) => Promise.resolve(void mails.push(m)), { origin, logger }),
    ).toBe(0);
    await admin.post('/api/bookmarks', {
      url: 'https://due.example/',
      title: 'Read the contract',
      remindAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const now = Date.now() + 25 * 60 * 60 * 1000;
    const send = (_s: unknown, m: (typeof mails)[number]) => {
      mails.push(m);
      return Promise.resolve();
    };
    expect(await sendDueDigests(db, send, { origin, logger, now })).toBe(1);
    const mail = mails.at(-1);
    expect(mail).toMatchObject({ to: 'admin@example.org', subject: 'Hort: due today' });
    expect(mail?.text).toContain('Read the contract <https://due.example/>');
    expect(mail?.text).toContain('http://localhost/rediscover');
    expect(mail?.html).toContain('<a href="https://due.example/">Read the contract</a>');
    // Not again within the day.
    expect(await sendDueDigests(db, send, { origin, logger, now: now + 60_000 })).toBe(0);
    const stored = db.select().from(users).get()?.settings;
    expect(typeof stored?.mailDigestSentAt).toBe('number');
    expect(stored?.mailDigest).toBe('daily');
  });
});

describe('saving by e-mail', () => {
  const imap = (overrides: Record<string, unknown> = {}) => ({
    enabled: true,
    host: 'imap.example.org',
    port: 993,
    tls: true,
    username: 'hort',
    password: 'imap-secret',
    mailbox: 'INBOX',
    address: 'hort@example.org',
    ...overrides,
  });

  it('gives everyone a secret address and saves the links mailed to it', async () => {
    const { admin, inbox, services, app, db } = await setup();
    const address = async (client = admin) =>
      ((await (await client.get('/api/settings/inbox')).json()) as { address: string | null })
        .address;
    expect(await address()).toBeNull();
    await expectApiError(
      await admin.put('/api/admin/mail/inbox', imap({ address: 'hort+x@example.org' })),
      400,
      'VALIDATION_FAILED',
    );
    const saved = (await (await admin.put('/api/admin/mail/inbox', imap())).json()) as Record<
      string,
      unknown
    >;
    expect(saved).toMatchObject({ enabled: true, hasPassword: true });
    expect(JSON.stringify(saved)).not.toContain('imap-secret');
    const mine = await address();
    expect(mine).toMatch(/^hort\+[a-z0-9]+@example\.org$/);
    expect(await address()).toBe(mine);

    setRegistrationOpen(db, true);
    const bob = createClient(app);
    await bob.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    const bobs = await address(bob);
    expect(bobs).not.toBe(mine);

    inbox.push(
      {
        uid: 1,
        recipients: [mine?.toUpperCase() ?? ''],
        subject: 'Fwd: Great article',
        text: 'Look at this: https://great.example/article?x=1. Cheers',
        html: '',
      },
      {
        uid: 2,
        recipients: ['someone@else.example'],
        subject: 'Spam',
        text: 'https://spam.example/',
        html: '',
      },
      {
        uid: 3,
        recipients: [bobs ?? ''],
        subject: 'Two links',
        text: '',
        html: '<p><a href="https://one.example/">one</a> and https://two.example/page</p>',
      },
    );
    // The job saving by e-mail runs with the other background jobs.
    await services.worker.runDue();
    while ((await services.worker.runDue()) > 0);
    const { processInbox } = await import('../mail/inbox.js');
    const logger = { info: () => undefined, error: () => undefined };
    const list = async (client: typeof admin) =>
      (
        (await (await client.get('/api/bookmarks')).json()) as {
          items: { url: string; title: string; source: string }[];
        }
      ).items;
    expect(await list(admin)).toEqual([
      expect.objectContaining({
        url: 'https://great.example/article?x=1',
        title: 'Great article',
        source: 'email',
      }),
    ]);
    expect((await list(bob)).map((b) => b.url).sort()).toEqual([
      'https://one.example/',
      'https://two.example/page',
    ]);

    // A new address: the old one no longer saves anything.
    const rotated = (
      (await (await admin.post('/api/settings/inbox/rotate')).json()) as { address: string }
    ).address;
    expect(rotated).not.toBe(mine);
    inbox.push({
      uid: 4,
      recipients: [mine ?? ''],
      subject: '',
      text: 'https://late.example/',
      html: '',
    });
    expect(
      await processInbox(db, services.mail.inbox, { archiveAvailable: false, logger }),
    ).toEqual({
      mails: 1,
      saved: 0,
    });
  });
});

describe('links from HTML mails', () => {
  it('reads link targets and text, skips styles, and stays fast on crafted HTML', async () => {
    const { linksFromMail } = await import('../mail/inbox.js');
    const html =
      '<style>.x{background:url(https://tracker.example/pixel)}</style>' +
      '<p>See <a href="https://one.example/a?x=1&amp;y=2">this</a> and https://two.example/b.</p>';
    expect(linksFromMail({ subject: 'Hi', text: '', html }).urls).toEqual([
      'https://one.example/a?x=1&y=2',
      'https://two.example/b',
    ]);
    const started = performance.now();
    linksFromMail({ subject: '', text: '', html: '<a '.repeat(100_000) });
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
