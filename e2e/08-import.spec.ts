import { fileURLToPath } from 'node:url';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

const EXPORT_FILE = fileURLToPath(new URL('./files/bookmarks-export.html', import.meta.url));

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await page.getByRole('link', { name: 'Settings' }).click();
});

test('import a bookmarks file, then re-import without duplicates', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByLabel('Export file (HTML, CSV, JSON or ZIP)').setInputFiles(EXPORT_FILE);
  await section.getByRole('button', { name: 'Import' }).click();

  const status = section.getByRole('status');
  await expect(status).toContainText('Import finished');
  await expect(status).toContainText('Recognized format: Netscape HTML');
  await expect(status).toContainText('2 bookmarks imported');
  await expect(status).toContainText('1 duplicate in the file merged');
  await expect(status).toContainText(
    '1 entry skipped (no web address, e.g. a bookmarklet or text note)',
  );
  await expect(status).toContainText('4 collections created');
  await expect(status).toContainText(
    'Favicons and preview images are now loaded in the background.',
  );

  // Second import: everything is already there.
  await section.getByLabel('Export file (HTML, CSV, JSON or ZIP)').setInputFiles(EXPORT_FILE);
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

test('a Raindrop.io CSV export keeps collections, tags and favorites', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByLabel('Export file (HTML, CSV, JSON or ZIP)').setInputFiles({
    name: 'raindrop.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite',
        `1,Raindrop Favorite,A note,,${FIXTURE_ORIGIN}/article?rd=fav,Import Reading/Raindrop Tools,"rd-tag, second",2024-01-01T00:00:00.000Z,,,true`,
        `2,Raindrop Inbox,,,${FIXTURE_ORIGIN}/article?rd=inbox,Unsorted,,2024-01-02T00:00:00.000Z,,,false`,
      ].join('\n'),
    ),
  });
  await section.getByRole('button', { name: 'Import' }).click();
  const status = section.getByRole('status');
  await expect(status).toContainText('Recognized format: Raindrop.io');
  await expect(status).toContainText('2 bookmarks imported');

  // Nested below an existing collection, so other tests see no new top-level collection.
  await page.goto(`/library?q=${encodeURIComponent('tag:rd-tag')}`);
  const item = page
    .getByRole('list', { name: 'Search results' })
    .getByRole('listitem')
    .filter({ hasText: 'Raindrop Favorite' });
  await expect(item).toHaveCount(1);
  await expect(item.getByRole('list', { name: 'Collections' })).toContainText(
    'Import Reading / Raindrop Tools',
  );
  await page.goto(`/library?q=${encodeURIComponent('is:pinned raindrop')}`);
  await expect(page.getByRole('link', { name: /^Raindrop Favorite/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Raindrop Inbox/ })).toBeHidden();
});

test('a file that is not a bookmarks export shows a translated error', async ({
  page,
  consoleGuard,
}) => {
  consoleGuard.allow(/status of 422/);
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByLabel('Export file (HTML, CSV, JSON or ZIP)').setInputFiles({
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
    section.getByLabel('Export file (HTML, CSV, JSON or ZIP)'),
  ).toHaveAccessibleDescription('Please choose a file.');
  await expectNoA11yViolations(page);
});
