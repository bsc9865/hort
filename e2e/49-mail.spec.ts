import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

const OFF = {
  enabled: false,
  host: '',
  port: 587,
  security: 'starttls',
  username: '',
  from: '',
  password: '',
};

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test.afterEach(async ({ page }) => {
  await page.request.put('/api/admin/mail', { data: OFF });
});

const mails = async (page: import('@playwright/test').Page) =>
  (await (await page.request.get(`${FIXTURE_ORIGIN}/mail-log`)).json()) as string[];

test('e-mail: the admin sets up SMTP, people choose a digest, "forgot password" mails a link', async ({
  page,
  browser,
}) => {
  await page.goto('/settings');
  const admin = page.getByRole('form', { name: 'E-mail (for everyone on this instance)' });
  await admin.getByLabel('Switch e-mail on').check();
  await admin.getByLabel('SMTP server').fill('127.0.0.1');
  await admin.getByLabel('Port').fill('4175');
  await admin.getByLabel('Encryption').selectOption('none');
  await admin.getByLabel('Sender').fill('Hort <hort@example.org>');
  await admin.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('E-mail settings saved.')).toBeVisible();
  const before = (await mails(page)).length;
  await admin.getByRole('button', { name: 'Send me a test mail' }).click();
  await expect(admin.getByText(/^Test mail sent to /)).toBeVisible();
  expect((await mails(page)).length).toBe(before + 1);
  expect((await mails(page)).at(-1)).toContain('Subject: Hort: test mail');
  await expectNoA11yViolations(page);

  // Everyone can now choose a digest.
  await page.reload();
  const notifications = page.getByRole('region', { name: 'Notifications' });
  await notifications.getByLabel('E-mail digest').selectOption('weekly');
  await expect(page.getByText('Saved.').first()).toBeVisible();
  await notifications.getByLabel('E-mail digest').selectOption('off');

  // Signed out: "Forgot your password?" sends a reset link.
  const anonymousContext = await browser.newContext();
  const anonymous = await anonymousContext.newPage();
  await anonymous.goto(page.url().replace(/\/settings.*$/, '/login'));
  await anonymous.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(anonymous.getByRole('heading', { name: 'Forgot your password' })).toBeVisible();
  await anonymous.getByLabel('Email').fill('admin@example.org');
  await expectNoA11yViolations(anonymous);
  await anonymous.getByRole('button', { name: 'Send link' }).click();
  await expect(anonymous.getByText(/If there is an account with this address/)).toBeVisible();
  await expect
    .poll(async () => (await mails(page)).at(-1) ?? '')
    .toContain('Subject: New password for Hort');
  const raw = (await mails(page)).at(-1) ?? '';
  // Quoted-printable: soft line breaks and =XX escapes.
  const decoded = raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  const link = /(http:\/\/127\.0\.0\.1:\d+\/reset-password\?token=[\w-]+)/.exec(decoded);
  expect(link).not.toBeNull();
  // The link opens the form to set a new password (not used here: other tests sign in).
  await anonymous.goto(link?.[1] ?? '');
  await expect(anonymous.getByLabel('New password', { exact: true })).toBeVisible();
  await anonymousContext.close();
});
