import { ADMIN, disableAutoArchive, expect, expectNoA11yViolations, test } from './fixtures.js';

test.describe('first-run setup', () => {
  test('the first visitor creates the admin account', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('heading', { name: 'Welcome to Hort' })).toBeVisible();
    await expect(
      page.getByText('You are setting up Hort. Your account gets all rights (administrator).'),
    ).toBeVisible();

    // Client-side validation with translated, field-linked messages.
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByLabel('Email')).toHaveAccessibleDescription('This field is required.');

    await page.getByLabel('Email').fill(ADMIN.email);
    await page.getByLabel('Password').fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByLabel('Password')).toHaveAccessibleDescription(
      'The password must be at least 9 characters long.',
    );

    await page.getByLabel('Password').fill(ADMIN.password);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
    // A brand-new account is welcomed with three ways to start.
    const welcome = page.getByRole('region', { name: 'Welcome to Hort' });
    await expect(welcome.getByRole('link', { name: /Bring your browser bookmarks/ })).toBeVisible();
    await expectNoA11yViolations(page);
    await welcome.getByRole('button', { name: /Save a first page/ }).click();
    const add = page.getByRole('dialog', { name: 'Add bookmark' });
    await expect(add).toBeVisible();
    await add.getByRole('button', { name: 'Cancel' }).click();
    await expect(add).toBeHidden();
    await page.getByRole('button', { name: 'Account' }).click();
    await expect(page.getByText(`Signed in as ${ADMIN.email}`)).toBeVisible();
    await page.keyboard.press('Escape');
    await disableAutoArchive(page.request);
  });

  test('registration is closed afterwards', async ({ page }) => {
    await page.goto('/register');
    await expect(page.getByRole('status')).toHaveText(
      'Registration is closed on this instance. Ask the administrator for access.',
    );
    await expect(page.getByLabel('Email')).toHaveCount(0);

    await page.goto('/login');
    await expect(page.getByRole('link', { name: 'Create account' })).toHaveCount(0);
  });
});
