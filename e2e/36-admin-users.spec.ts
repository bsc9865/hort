import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test('invite a person, reset their password and remove the account', async ({ page, browser }) => {
  await page.goto('/settings?section=admin');
  await page.getByRole('link', { name: 'Users', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Anyone who knows the address can register')).not.toBeChecked();
  await expectNoA11yViolations(page);

  // Without e-mail set up, links are passed on by hand.
  await expect(page.getByText(/Hort sends no email, so pass links on yourself/)).toBeVisible();

  // Days out of range are explained, not silently corrected.
  const days = page.getByLabel('Valid for (days)');
  await days.fill('0');
  await expect(days).toHaveAccessibleDescription('Enter a whole number of days from 1 to 30.');
  await expect(page.getByRole('button', { name: 'Create invite link' })).toBeDisabled();
  await days.fill('7');

  // Invite link → the new person registers in their own browser.
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = page.getByTestId('created-link');
  await expect(link).toHaveText(/\/register\?invite=/);
  const inviteUrl = (await link.textContent()) ?? '';
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('list', { name: 'Invite links' }).getByRole('listitem')).toHaveCount(
    1,
  );

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(inviteUrl);
  await expect(guestPage.getByRole('heading', { name: 'You are invited' })).toBeVisible();
  await guestPage.getByLabel('Email').fill('invited@example.org');
  await guestPage.getByLabel('Password').fill('invited person password');
  await guestPage.getByRole('button', { name: /Create account|Register/ }).click();
  await expect(guestPage.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
  // The link is used up.
  await guestPage.context().clearCookies();
  await guestPage.goto(inviteUrl);
  await expect(guestPage.getByText('This invite link is invalid, used or expired.')).toBeVisible();

  await page.reload();
  const account = page.locator('[data-user="invited@example.org"]');
  await expect(account).toContainText('0 bookmarks');
  await expect(page.getByText('No open invites.')).toBeVisible();

  // Forgotten password: the admin makes a reset link.
  await account
    .getByRole('button', { name: 'Create a password reset link for invited@example.org' })
    .click();
  const resetUrl = (await page.getByTestId('created-link').textContent()) ?? '';
  expect(resetUrl).toMatch(/\/reset-password\?token=/);
  await guestPage.goto(resetUrl);
  await expect(guestPage.getByText('For invited@example.org')).toBeVisible();
  await guestPage.getByLabel('New password').fill('a brand new password');
  await guestPage.getByRole('button', { name: 'Save password' }).click();
  await expect(guestPage.getByText('Password changed.')).toBeVisible();
  await guestPage.getByRole('link', { name: 'To sign in' }).click();
  await guestPage.getByLabel('Email').fill('invited@example.org');
  await guestPage.getByLabel('Password').fill('a brand new password');
  await guestPage.getByRole('button', { name: 'Sign in' }).click();
  await expect(guestPage.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
  await guest.close();

  // Remove the account again (with confirmation).
  await account.getByRole('button', { name: 'Delete account invited@example.org' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete account invited@example.org' });
  await dialog.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByText('Account invited@example.org deleted.')).toBeVisible();
  await expect(account).toHaveCount(0);
});
