import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test('settings are grouped in categories with their own address', async ({ page }) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  const categories = page.getByRole('navigation', { name: 'Settings categories' });
  // Appearance first; only one category is shown at a time.
  await expect(categories.getByRole('link', { name: 'Appearance' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('region', { name: 'Appearance' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Import' })).toHaveCount(0);
  await expectNoA11yViolations(page);

  await categories.getByRole('link', { name: 'Import & export' }).click();
  await expect(page).toHaveURL(/section=data/);
  await expect(page.getByRole('region', { name: 'Import' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Export' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Appearance' })).toHaveCount(0);

  // The browser extension: how to get it and what to enter, with this server's address.
  await categories.getByRole('link', { name: 'Apps & devices' }).click();
  const extension = page.getByRole('region', { name: 'Browser extension' });
  await expect(extension.getByRole('link', { name: 'Create an API token' })).toBeVisible();
  await expect(extension.getByText(new URL(page.url()).origin)).toBeVisible();

  // Administrators get their own category.
  await categories.getByRole('link', { name: 'Administration' }).click();
  await expect(page.getByRole('region', { name: 'Automatic backups', exact: true })).toBeVisible();

  // Older links to a section anchor open its category.
  await page.goto('/settings#api-tokens');
  await expect(page.getByRole('region', { name: 'API tokens' })).toBeVisible();
  await expect(categories.getByRole('link', { name: 'Security & API' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('a personal backup to WebDAV keeps its password hidden; admins can switch it off', async ({
  page,
}) => {
  await page.goto('/settings?section=data');
  const backup = page.getByRole('region', { name: 'Automatic backup' });
  await backup.getByLabel('Back up automatically').check();
  await backup
    .getByLabel('WebDAV folder')
    .fill('https://cloud.example.org/remote.php/dav/files/ada/Hort');
  await backup.getByLabel('User name').fill('ada');
  await backup.getByLabel('Password').fill('app-password');
  await backup.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Backup saved.')).toBeVisible();
  await page.reload();
  await expect(backup.getByLabel('Password')).toHaveValue('');
  await expect(backup.getByLabel('Password')).toHaveAttribute(
    'placeholder',
    'stored – leave empty to keep it',
  );
  await expectNoA11yViolations(page);

  await page.goto('/settings?section=admin');
  // The box follows the server's answer (a click, then the saved state).
  const allow = page
    .getByRole('region', { name: 'Personal backups' })
    .getByLabel('People may set up their own backups');
  await allow.click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(allow).not.toBeChecked();
  await page.goto('/settings?section=data');
  await expect(backup).toContainText('Personal backups are switched off on this server.');
  // Back on, for the tests after this one.
  await page.request.put('/api/admin/user-backups', { data: { allowed: true } });
});

test('subscribe to a feed: its entries arrive as bookmarks', async ({ page, consoleGuard }) => {
  await page.goto('/settings?section=data');
  const section = page.getByRole('region', { name: 'Subscribe to feeds' });
  // A page without a feed: said at the field, in plain words (the API answers 400).
  consoleGuard.allow(/status of 400/);
  await section.getByLabel('Feed address').fill(`${FIXTURE_ORIGIN}/article?no-feed=1`);
  await section.getByRole('button', { name: 'Subscribe', exact: true }).click();
  await expect(section.getByLabel('Feed address')).toHaveAccessibleDescription(
    /There is no RSS or Atom feed at this address/,
  );
  await section.getByLabel('Feed address').fill(`${FIXTURE_ORIGIN}/feed.xml`);
  await section.getByRole('button', { name: 'Subscribe', exact: true }).click();
  await expect(page.getByText('Subscribed to “Fixture Feed” – 2 articles saved.')).toBeVisible();
  const list = section.getByRole('list', { name: 'Subscribed feeds' });
  await expect(list).toContainText('Fixture Feed');
  await expectNoA11yViolations(page);

  await page.goto(`/library?q=${encodeURIComponent('"Feed Recipe"')}`);
  await expect(page.getByRole('link', { name: /^Feed Recipe/ }).first()).toBeVisible();

  await page.goto('/settings?section=data');
  await list.getByRole('button', { name: 'Unsubscribe: Fixture Feed' }).click();
  await expect(page.getByText('Unsubscribed – the saved bookmarks stay.')).toBeVisible();
});
