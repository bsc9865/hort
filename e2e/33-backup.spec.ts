import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await page.getByRole('link', { name: 'Settings' }).click();
});

test('administrators configure backups, back up now and download the file', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Automatic backups' });
  await expect(section).toContainText('Automatic backups are off.');

  // Weekly at 04:00 into the default local folder.
  await section.getByLabel('Back up automatically').check();
  await section.getByLabel('How often').selectOption('weekly');
  await section.getByLabel('Day of the week').selectOption({ label: 'Sunday' });
  await section.getByLabel('Time').selectOption({ label: '04:00' });
  await section.getByLabel('Keep the last backups (number)').fill('3');
  await expect(section.getByRole('radio', { name: 'Local folder' })).toBeChecked();
  await section.getByRole('button', { name: 'Save backup settings' }).click();
  await expect(page.getByText('Backup settings saved.')).toBeVisible();
  await expect(section).toContainText('Next automatic backup:');

  // Other targets ask for their details; secrets are never shown again.
  await section.getByRole('radio', { name: 'S3-compatible storage' }).check();
  await expect(section.getByLabel('Endpoint URL')).toBeVisible();
  await expect(section.getByLabel('Secret access key')).toHaveValue('');
  await section.getByRole('radio', { name: 'Local folder' }).check();
  await expectNoA11yViolations(page);

  await section.getByRole('button', { name: 'Back up now' }).click();
  await expect(section).toContainText(/Last backup: .+ \(Local folder\)\./, { timeout: 30_000 });
  const files = section.getByRole('list', { name: 'Backups in the local folder' });
  await expect(files.getByRole('listitem')).toHaveCount(1);
  const href = await files.getByRole('link').getAttribute('href');
  expect(href).toMatch(/^\/api\/admin\/backup\/files\/hort-backup-.+\.zip$/);
  const download = await page.request.get(href ?? '');
  expect(download.status()).toBe(200);
  expect(download.headers()['content-type']).toBe('application/zip');
  expect((await download.body()).subarray(0, 2).toString()).toBe('PK');

  // Turn automatic backups off again for the other specs.
  await section.getByLabel('Back up automatically').uncheck();
  await section.getByRole('button', { name: 'Save backup settings' }).click();
  await expect(section).toContainText('Automatic backups are off.');
});
