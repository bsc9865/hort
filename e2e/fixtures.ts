import AxeBuilder from '@axe-core/playwright';
import {
  test as base,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';

/** Local website the tests bookmark (e2e/fixture-site.mjs, started by playwright.config.ts). */
export const FIXTURE_ORIGIN = 'http://127.0.0.1:4174';

export const ADMIN = { email: 'admin@example.org', password: 'correct horse battery' };

interface ConsoleGuard {
  /** Tolerate console errors matching `pattern` in this test (e.g. an expected 401). */
  allow: (pattern: RegExp) => void;
}

export const test = base.extend<{
  consoleGuard: ConsoleGuard;
  /**
   * Library layout for the test. Most specs check the full list, whose actions are visible
   * buttons; 59-compact-library covers the compact default (ADR 0091).
   */
  libraryLayout: 'compact' | 'list' | 'cards' | 'moodboard';
}>({
  libraryLayout: ['list', { option: true }],
  page: async ({ page, libraryLayout }, use) => {
    await page.addInitScript((layout) => {
      try {
        if (localStorage.getItem('hort.libraryLayout') === null) {
          localStorage.setItem('hort.libraryLayout', layout);
        }
      } catch {
        // about:blank and opaque origins have no storage.
      }
    }, libraryLayout);
    await use(page);
  },
  // Every test fails on console errors or uncaught exceptions (Definition of Done).
  consoleGuard: [
    async ({ page }, use) => {
      const errors: string[] = [];
      const allowed: RegExp[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('pageerror', (error) => errors.push(error.message));
      await use({ allow: (pattern) => allowed.push(pattern) });
      expect(
        errors.filter((error) => !allowed.some((pattern) => pattern.test(error))),
        'console errors',
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Creates the admin through the API unless the instance is already set up. */
export async function ensureAdmin(request: APIRequestContext): Promise<void> {
  const status = (await (await request.get('/api/auth/status')).json()) as {
    setupRequired: boolean;
  };
  if (status.setupRequired) {
    const res = await request.post('/api/auth/register', { data: ADMIN });
    expect(res.status()).toBe(201);
    await disableAutoArchive(request);
  }
}

/**
 * The shared test instance would otherwise archive every bookmark the tests save (a browser
 * running in the background, badges appearing). The archive test archives explicitly. The
 * introduction (ADR 0104) is settled too: it would cover the page of a fresh account;
 * 01-setup and 60-help test it.
 */
export async function disableAutoArchive(request: APIRequestContext): Promise<void> {
  const res = await request.patch('/api/settings', {
    data: { archiveOnSave: false, tour: 'done' },
  });
  expect(res.ok()).toBe(true);
}

/**
 * Views live in the account (ADR 0106), so a layout or order chosen by one test would carry
 * over to the next: tests about views start from the defaults.
 */
export async function resetViews(request: APIRequestContext): Promise<void> {
  const res = await request.patch('/api/settings', {
    data: { libraryView: {}, collectionViews: {} },
  });
  expect(res.ok()).toBe(true);
}

export async function login(page: Page, user = ADMIN): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
}

/** Signs out through the account menu of the header (docs/DESIGN.md). */
export async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
}

export async function expectNoA11yViolations(page: Page): Promise<void> {
  // Colors measured mid-transition (e.g. a button fading back from its disabled state) would
  // give random contrast failures: wait until running CSS transitions and animations end.
  await page.waitForFunction(
    () => document.getAnimations().every((animation) => animation.playState !== 'running'),
    undefined,
    { timeout: 5_000 },
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const violations = results.violations.map(
    (v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(violations, `accessibility violations on ${page.url()}`).toEqual([]);
}

/**
 * Shows the bookmark dialog's "More options" (description, note, reminder, …; ADR 0091). An
 * edited bookmark that already uses them opens with them shown.
 */
export async function openMoreOptions(dialog: Locator): Promise<void> {
  const toggle = dialog.getByRole('button', { name: /^More options/ });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}
