import { createHmac } from 'node:crypto';
import { ADMIN, ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

// Runs last: two-factor sign-in on the shared admin would break the other specs' login, so
// every test turns it off again (also when it fails halfway).

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function totp(secret: string, offsetSteps = 0): string {
  let bits = '';
  for (const char of secret.replace(/\s/g, '')) {
    bits += BASE32.indexOf(char).toString(2).padStart(5, '0');
  }
  const key = Buffer.from(bits.match(/.{8}/g)?.map((byte) => parseInt(byte, 2)) ?? []);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offsetSteps));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Two unused recovery codes: one to sign in again, one to turn 2FA off after a failure. */
let spareCodes: string[] = [];

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test.afterEach(async ({ playwright, baseURL }) => {
  const [signInCode, disableCode] = spareCodes;
  spareCodes = [];
  if (!signInCode || !disableCode) return;
  // A fresh client: the page may be signed out halfway through the second step.
  const api = await playwright.request.newContext({ baseURL: baseURL ?? '' });
  const signIn = await api.post('/api/auth/login', {
    data: { email: ADMIN.email, password: ADMIN.password },
  });
  if (signIn.status() === 202) {
    const { challenge } = (await signIn.json()) as { challenge: string };
    await api.post('/api/auth/login/2fa', { data: { challenge, code: signInCode } });
  }
  const off = await api.post('/api/auth/2fa/disable', {
    data: { password: ADMIN.password, code: disableCode },
  });
  await api.dispose();
  expect([204, 409]).toContain(off.status());
});

test('turn on two-factor sign-in, sign in with a recovery code, turn it off', async ({
  page,
  consoleGuard,
}) => {
  consoleGuard.allow(/status of 401/);
  await page.getByRole('link', { name: 'Settings' }).click();
  const section = page.getByRole('region', { name: 'Two-factor sign-in' });
  await expect(section).toContainText('Two-factor sign-in is off.');
  await section.getByRole('button', { name: 'Turn on two-factor sign-in' }).click();
  await expect(section.getByLabel('Your password')).toBeFocused();
  await section.getByLabel('Your password').fill(ADMIN.password);
  await section.getByRole('button', { name: 'Continue' }).click();

  await expect(
    section.getByRole('img', { name: 'QR code for your authenticator app' }),
  ).toBeVisible();
  const secret = (await section.getByTestId('totp-secret').textContent()) ?? '';
  expect(secret.replace(/\s/g, '')).toMatch(/^[A-Z2-7]{32}$/);
  await expectNoA11yViolations(page);
  // A wrong code is explained; the right one turns 2FA on.
  await section.getByLabel('Code from the app').fill(totp(secret, 5));
  await section.getByRole('button', { name: 'Turn on', exact: true }).click();
  await expect(section.getByRole('alert')).toContainText('This code is not correct.');
  await section.getByLabel('Code from the app').fill(totp(secret));
  await section.getByRole('button', { name: 'Turn on', exact: true }).click();

  const codes = section.getByRole('list', { name: 'Your recovery codes' }).getByRole('listitem');
  await expect(codes).toHaveCount(10);
  const recovery = await codes.allTextContents();
  spareCodes = [recovery[8] ?? '', recovery[9] ?? ''];
  await expect(section.getByRole('heading', { name: 'Your recovery codes' })).toBeFocused();
  await section.getByRole('button', { name: 'I have stored the codes' }).click();
  await expect(section).toContainText('Two-factor sign-in is on. 10 unused recovery codes left.');

  // Signing in now needs the second step.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Two-factor sign-in' })).toBeVisible();
  await expect(page.getByLabel('Code')).toBeFocused();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('This code is not correct.');
  await expectNoA11yViolations(page);
  await page.getByLabel('Code').fill((recovery[0] ?? '').toUpperCase());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();

  // Turn it off again with another recovery code.
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(section).toContainText('9 unused recovery codes left.');
  await section.getByRole('button', { name: 'Turn off' }).click();
  const confirm = section.getByRole('form', { name: 'Turn off two-factor sign-in' });
  await confirm.getByLabel('Your password').fill(ADMIN.password);
  await confirm.getByLabel('Code from the app or a recovery code').fill(recovery[1] ?? '');
  await confirm.getByRole('button', { name: 'Turn off' }).click();
  await expect(section).toContainText('Two-factor sign-in is off.');
  spareCodes = [];
});
