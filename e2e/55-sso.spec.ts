import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
  signOut,
} from './fixtures.js';

test('single sign-on: set up, join with an invite, sign in again, unknown people are refused', async ({
  page,
  browser,
  request,
}) => {
  await ensureAdmin(request);
  await login(page);
  await page.goto('/settings?section=admin');
  const form = page.getByRole('form', { name: 'Single sign-on (OpenID Connect)' });
  await form.getByLabel('Turn single sign-on on').check();
  await form.getByLabel('Issuer URL').fill(`${FIXTURE_ORIGIN}/oidc`);
  await form.getByLabel('Client ID').fill('hort-e2e');
  await form.getByLabel('Client secret').fill('e2e-secret');
  await form.getByLabel('Button text').fill('Company account');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Single sign-on settings saved.')).toBeVisible();
  await form.getByRole('button', { name: 'Test connection' }).click();
  await expect(form.getByRole('status')).toHaveText(`Connection works: ${FIXTURE_ORIGIN}/oidc`);

  const { path } = (await (
    await page.request.post('/api/admin/invites', { data: { role: 'user' } })
  ).json()) as { path: string };
  const email = `sso-${String(Date.now())}@example.org`;
  const viaProvider = async (target: typeof page, address: string) => {
    await target.getByRole('link', { name: 'Sign in with Company account' }).click();
    await expect(target.getByRole('heading', { name: 'Company sign-in' })).toBeVisible();
    await target.getByLabel('Work e-mail').fill(address);
    await target.getByRole('button', { name: 'Continue' }).click();
  };

  const context = await browser.newContext({ locale: 'en-US' });
  const guest = await context.newPage();
  try {
    // Joining with the invite creates the account through the provider.
    await guest.goto(path);
    await viaProvider(guest, email);
    await expect(guest.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
    // A new account gets the quick tour first (ADR 0104).
    await guest
      .getByRole('dialog', { name: 'A quick tour of Hort' })
      .getByRole('button', { name: 'Skip' })
      .click();

    // Signing in again finds the linked account.
    await signOut(guest);
    await expect(guest).toHaveURL(/\/login/);
    await expectNoA11yViolations(guest);
    await viaProvider(guest, email);
    await expect(guest.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();

    // Someone without an account or invite is turned away with a message.
    await signOut(guest);
    await viaProvider(guest, 'stranger@example.org');
    await expect(guest.getByRole('alert')).toHaveText(
      'There is no Hort account for this e-mail address. Ask your administrator for an invite.',
    );
  } finally {
    await context.close();
    // Other tests expect the plain sign-in page.
    const current = (await (await page.request.get('/api/admin/oidc')).json()) as Record<
      string,
      unknown
    >;
    const { hasClientSecret: _h, redirectUri: _r, ...rest } = current;
    await page.request.put('/api/admin/oidc', { data: { ...rest, enabled: false } });
  }
});
