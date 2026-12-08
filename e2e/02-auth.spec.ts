import { ADMIN, ensureAdmin, expect, login, signOut, test } from './fixtures.js';

test.beforeEach(async ({ request }) => {
  await ensureAdmin(request);
});

test.describe('sign in and out', () => {
  test('without e-mail, "Forgot your password?" points to the administrator', async ({ page }) => {
    await page.goto('/login');
    await page.getByText('Forgot your password?').click();
    await expect(
      page.getByText('Please ask whoever set up Hort. They can create a reset link for you'),
    ).toBeVisible();
  });

  test('signed-out visitors are sent to the login page', async ({ page }) => {
    await page.goto('/library');
    await expect(page).toHaveURL(/\/login\?redirect=%2Flibrary$/);
    await expect(page.getByRole('heading', { name: 'Sign in to Hort' })).toBeVisible();
  });

  test('login returns to the originally requested page', async ({ page }) => {
    await page.goto('/settings');
    await page.getByLabel('Email').fill(ADMIN.email.toUpperCase());
    await page.getByLabel('Password').fill(ADMIN.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  test('a wrong password shows a translated error', async ({ page, consoleGuard }) => {
    consoleGuard.allow(/status of 401/);
    await page.goto('/login');
    await page.getByLabel('Email').fill(ADMIN.email);
    await page.getByLabel('Password').fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('the session survives a reload and ends with sign out', async ({ page }) => {
    await login(page);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();

    await signOut(page);
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
  });

  test('signed-in users skip the login page', async ({ page }) => {
    await login(page);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/$/);
  });

  test('external redirect targets are ignored', async ({ page }) => {
    await page.goto('/login?redirect=//evil.example');
    await page.getByLabel('Email').fill(ADMIN.email);
    await page.getByLabel('Password').fill(ADMIN.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  });

  test('unknown pages show a not-found page', async ({ page }) => {
    await page.goto('/does-not-exist');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  });
});
