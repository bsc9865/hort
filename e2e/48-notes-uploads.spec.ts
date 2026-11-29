import { crc32, deflateSync } from 'node:zlib';
import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

/** A small PNG in one color (for the color search). */
function solidPng(r: number, g: number, b: number, size = 8): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bit, RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([r, g, b]).flat())]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array<Buffer>(size).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
);

/** A valid PDF with one line of text (the search reads it, ADR 0067). */
function textPdf(text: string): Buffer {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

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

test('the text of an uploaded PDF is searchable', async ({ page }) => {
  const word = `zebrafish${String(Date.now())}`;
  await page.goto('/library');
  await page.getByRole('button', { name: 'Add bookmark' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
  await dialog.getByRole('button', { name: 'File' }).click();
  await dialog.getByLabel('File', { exact: true }).setInputFiles({
    name: 'study.pdf',
    mimeType: 'application/pdf',
    buffer: textPdf(`A study of ${word} migration`),
  });
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog).toBeHidden();

  // The text is extracted in the background.
  await expect(async () => {
    await page.goto(`/library?q=${word}`);
    await expect(
      page
        .getByRole('list', { name: 'Search results' })
        .getByRole('listitem')
        .filter({ hasText: 'study.pdf' }),
    ).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByText('In the archived page:')).toBeVisible();
});

test('uploaded images are found by their main color', async ({ page }) => {
  const stamp = String(Date.now());
  await page.goto('/library');
  await page.getByRole('button', { name: 'Add bookmark' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
  await dialog.getByRole('button', { name: 'File' }).click();
  await dialog.getByLabel('File', { exact: true }).setInputFiles({
    name: `tomato-${stamp}.png`,
    mimeType: 'image/png',
    buffer: solidPng(220, 30, 30),
  });
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog).toBeHidden();

  await page.goto(`/library?q=${encodeURIComponent(`color:red tomato-${stamp}`)}`);
  const item = page
    .getByRole('list', { name: 'Search results' })
    .getByRole('listitem')
    .filter({ hasText: `tomato-${stamp}.png` });
  await expect(item).toBeVisible();
  await expect(item.getByText('Main color: Red')).toBeAttached();
  await page.goto(`/library?q=${encodeURIComponent(`color:blue tomato-${stamp}`)}`);
  await expect(page.getByText(`tomato-${stamp}.png`)).toBeHidden();
});
