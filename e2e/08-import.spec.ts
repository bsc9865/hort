import { crc32 } from 'node:zlib';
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
  await page.goto('/settings?section=data');
});

test('import a bookmarks file, then re-import without duplicates', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section
    .getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)')
    .setInputFiles(EXPORT_FILE);
  await section.getByRole('button', { name: 'Import', exact: true }).click();

  const status = section.getByRole('status');
  await expect(status).toContainText('Import finished');
  await expect(status).toContainText('Recognized format: Browser bookmarks (HTML)');
  await expect(status).toContainText('2 bookmarks imported');
  await expect(status).toContainText('1 duplicate in the file merged');
  await expect(status).toContainText(
    '1 entry skipped (no web address, e.g. a bookmarklet or text note)',
  );
  await expect(status).toContainText('4 collections created');
  await expect(status).toContainText(
    'Site icons and preview images are now loading in the background.',
  );

  // Second import: everything is already there.
  await section
    .getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)')
    .setInputFiles(EXPORT_FILE);
  await section.getByRole('button', { name: 'Import', exact: true }).click();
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
  await section.getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)').setInputFiles({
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
  await section.getByRole('button', { name: 'Import', exact: true }).click();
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
  await section.getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)').setInputFiles({
    name: 'notes.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<html><body><p>Just notes</p></body></html>'),
  });
  await section.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(section.getByRole('alert')).toContainText('This file is not a bookmarks export.');
});

test('the import section is accessible', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(
    section.getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)'),
  ).toHaveAccessibleDescription('Please choose a file.');
  await expectNoA11yViolations(page);
});

/** A ZIP without compression (enough for small test archives). */
function storedZip(files: { name: string; data: string }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const data = Buffer.from(file.data);
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(header, name, data);
    central.push(entry, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

test('imports YouTube playlists from Google Takeout and Hacker News favorites', async ({
  page,
}) => {
  await page.goto('/settings?section=data');
  const section = page.getByRole('region', { name: 'Import' });
  await section.getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)').setInputFiles({
    name: 'takeout.zip',
    mimeType: 'application/zip',
    buffer: storedZip([
      {
        name: 'Takeout/YouTube and YouTube Music/playlists/Watch later-videos.csv',
        data: 'Video ID,Playlist Video Creation Timestamp\nE2eVideo001,2025-03-01T10:00:00+00:00\n',
      },
    ]),
  });
  await section.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(section.getByText('Recognized format: YouTube (Google Takeout)')).toBeVisible();

  await section.getByText('Other services').click();
  await section.getByLabel('Hacker News favorites (user name)').fill('e2e');
  await section.getByRole('button', { name: 'Fetch favorites' }).click();
  await expect(section.getByText('Recognized format: Hacker News')).toBeVisible();
  await expectNoA11yViolations(page);

  const lookup = (await (
    await page.request.get(
      `/api/bookmarks/lookup?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/article?hn=1`)}`,
    )
  ).json()) as { bookmark: { collectionPaths: string[] } | null };
  expect(lookup.bookmark?.collectionPaths).toEqual(['Hacker News']);
});

test('after an import, the next steps lead to the cockpit and the library', async ({ page }) => {
  const stamp = String(Date.now());
  const file = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
<DT><H3>Next Steps ${stamp}</H3><DL><p><DT><A HREF="${FIXTURE_ORIGIN}/article?next=${stamp}">Next Steps Link</A></DL><p>
</DL><p>`;
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)').setInputFiles({
    name: 'next.html',
    mimeType: 'text/html',
    buffer: Buffer.from(file),
  });
  await section.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(section.getByRole('link', { name: 'Show in the library' })).toBeVisible();
  await section.getByRole('link', { name: 'Build your cockpit from them' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create cockpit from collections' });
  await expect(
    dialog.getByRole('checkbox', { name: new RegExp(`Next Steps ${stamp}`) }),
  ).toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/create=/);
});
