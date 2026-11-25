import { fileURLToPath } from 'node:url';
import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

const EXPORT_FILE = fileURLToPath(new URL('./files/bookmarks-export.html', import.meta.url));

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await page.getByRole('link', { name: 'Settings' }).click();
});

test('import a bookmarks file, then re-import without duplicates', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByLabel('Bookmarks file (HTML or Hort JSON)').setInputFiles(EXPORT_FILE);
  await section.getByRole('button', { name: 'Import' }).click();

  const status = section.getByRole('status');
  await expect(status).toContainText('Import finished');
  await expect(status).toContainText('2 bookmarks imported');
  await expect(status).toContainText('1 duplicate in the file merged');
  await expect(status).toContainText('1 entry skipped (not a web address, e.g. a bookmarklet)');
  await expect(status).toContainText('4 collections created');
  await expect(status).toContainText(
    'Favicons and preview images are now loaded in the background.',
  );

  // Second import: everything is already there.
  await section.getByLabel('Bookmarks file (HTML or Hort JSON)').setInputFiles(EXPORT_FILE);
  await section.getByRole('button', { name: 'Import' }).click();
  await expect(status).toContainText('0 bookmarks imported');
  await expect(status).toContainText('2 already saved – skipped');

  await page.getByRole('link', { name: 'Library' }).click();
  const mail = page
    .getByRole('list', { name: 'Bookmarks' })
    .getByRole('listitem')
    .filter({ hasText: 'Imported Mail' });
  await expect(mail).toHaveCount(1);
  const collections = mail.getByRole('list', { name: 'Collections' });
  await expect(collections).toContainText('Import Reading / Later');
  await expect(collections).toContainText('Import Work / Daily Tools');
  await expect(mail.getByRole('list', { name: 'Tags' })).toContainText('#imported tag');
});

test('a file that is not a bookmarks export shows a translated error', async ({
  page,
  consoleGuard,
}) => {
  consoleGuard.allow(/status of 422/);
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByLabel('Bookmarks file (HTML or Hort JSON)').setInputFiles({
    name: 'notes.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<html><body><p>Just notes</p></body></html>'),
  });
  await section.getByRole('button', { name: 'Import' }).click();
  await expect(section.getByRole('alert')).toContainText('This file is not a bookmarks export.');
});

test('the import section is accessible', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByRole('button', { name: 'Import' }).click();
  await expect(
    section.getByLabel('Bookmarks file (HTML or Hort JSON)'),
  ).toHaveAccessibleDescription('Please choose a file.');
  await expectNoA11yViolations(page);
});
