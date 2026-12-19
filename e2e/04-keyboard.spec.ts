import type { Page } from '@playwright/test';
import { ADMIN, ensureAdmin, expect, test } from './fixtures.js';

test.beforeEach(async ({ request }) => {
  await ensureAdmin(request);
});

/** Accessible-ish name of the focused element. */
function focusedName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el === document.body) return '';
    const label = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null;
    // Like screen readers: aria-hidden content (e.g. a shortcut hint) is not part of the name.
    const visible = el.cloneNode(true) as HTMLElement;
    for (const hidden of visible.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    return (label ?? el.getAttribute('aria-label') ?? visible.textContent).trim();
  });
}

test('the whole sign-in flow works with the keyboard only', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in to Hort' })).toBeVisible();

  await page.keyboard.press('Tab');
  expect(await focusedName(page)).toBe('Skip to content');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeVisible();

  await page.keyboard.press('Tab');
  expect(await focusedName(page)).toBe('Email');
  await page.keyboard.type(ADMIN.email);
  await page.keyboard.press('Tab');
  expect(await focusedName(page)).toBe('Password');
  await page.keyboard.type(ADMIN.password);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Cockpit – Hort');

  // After client-side navigation focus starts at the top again, like a page load,
  // and navigation and sign out are reachable in a sensible tab order.
  const order: string[] = [];
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    const name = await focusedName(page);
    order.push(name);
    if (name === 'Account') break;
  }
  expect(order).toEqual([
    'Skip to content',
    'Hort',
    'Cockpit',
    'Library',
    'Settings',
    'Search bookmarks',
    'Commands',
    'Add bookmark',
    'Account',
  ]);

  // The account menu opens with Enter: settings, help, then signing out.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  expect(await focusedName(page)).toBe('Settings');
  await page.keyboard.press('Tab');
  expect(await focusedName(page)).toBe('Help');
  await page.keyboard.press('Tab');
  expect(await focusedName(page)).toBe('Sign out');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page).toHaveTitle('Sign in to Hort – Hort');
});

test('page changes are announced to screen readers', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: 'Library' }).click();
  await expect(page.locator('#route-announcer')).toHaveText('Library – Hort');
});

test('settings controls are keyboard operable', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill(ADMIN.password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveTitle('Cockpit – Hort');
  await page.getByRole('link', { name: 'Settings' }).press('Enter');
  await expect(page).toHaveTitle('Settings – Hort');

  await page.getByLabel('Light').focus();
  await page.keyboard.press('ArrowRight'); // radio group: Light → Dark
  await expect(page.getByLabel('Dark')).toBeChecked();
  await expect(page.locator('html')).toHaveClass(/dark/);
});
