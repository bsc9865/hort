import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
);

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test('save a note and upload a file from the add dialog', async ({ page }) => {
  const stamp = String(Date.now());
  await page.goto('/library');
  await page.getByRole('button', { name: 'Add bookmark' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
  await dialog.getByRole('button', { name: 'Note' }).click();
  await dialog.getByLabel('Title').fill(`Shopping ${stamp}`);
  await dialog.getByLabel('Text').fill('- coffee\n- **bread**');
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Save note' }).click();
  await expect(dialog).toBeHidden();

  await page.goto(`/library?q=${encodeURIComponent(`Shopping ${stamp}`)}`);
  const note = page
    .getByRole('list', { name: 'Search results' })
    .getByRole('listitem')
    .filter({ hasText: `Shopping ${stamp}` });
  await expect(note.getByText('Note', { exact: true })).toBeVisible();
  await expect(note.getByText('bread')).toBeVisible();

  // Upload a PDF.
  await page.getByRole('button', { name: 'Add bookmark' }).click();
  await dialog.getByRole('button', { name: 'File' }).click();
  await dialog.getByLabel('File', { exact: true }).setInputFiles({
    name: `paper-${stamp}.pdf`,
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog).toBeHidden();

  await page.goto(`/library?q=${encodeURIComponent(`paper-${stamp}`)}`);
  const file = page
    .getByRole('list', { name: 'Search results' })
    .getByRole('listitem')
    .filter({ hasText: `paper-${stamp}.pdf` });
  await expect(file.getByText(/^PDF · \d+ B$/)).toBeVisible();
  const href = await file
    .getByRole('link', { name: new RegExp(`^paper-${stamp}`) })
    .getAttribute('href');
  expect(href).toMatch(/^\/api\/bookmarks\/[^/]+\/file$/);
  const res = await page.request.get(href ?? '');
  expect(res.headers()['content-type']).toBe('application/pdf');
  expect(Buffer.from(await res.body()).equals(PDF)).toBe(true);
});
