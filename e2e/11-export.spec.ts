import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

const EXPORT_FILE = fileURLToPath(new URL('./files/bookmarks-export.html', import.meta.url));

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  // Make sure there is something to export.
  const res = await page.request.post('/api/imports', {
    multipart: {
      file: { name: 'export.html', mimeType: 'text/html', buffer: readFileSync(EXPORT_FILE) },
    },
  });
  expect(res.status()).toBe(200);
  await page.goto('/settings?section=data');
});

async function download(page: Page, linkName: string) {
  const section = page.getByRole('region', { name: 'Export', exact: true });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    section.getByRole('link', { name: linkName }).click(),
  ]);
  const path = await file.path();
  return { name: file.suggestedFilename(), content: readFileSync(path, 'utf8') };
}

test('download all four formats', async ({ page }) => {
  const json = await download(page, 'Download JSON');
  expect(json.name).toMatch(/^hort-export-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(json.content) as {
    format: string;
    version: number;
    bookmarks: { title: string }[];
  };
  expect(data).toMatchObject({ format: 'hort-export', version: 1 });
  expect(data.bookmarks.map((b) => b.title)).toContain('Imported Mail');

  const html = await download(page, 'Download HTML');
  expect(html.name).toMatch(/\.html$/);
  expect(html.content).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
  expect(html.content).toMatch(/<H3[^>]*>Import Work<\/H3>/);

  const csv = await download(page, 'Download CSV');
  expect(csv.name).toMatch(/\.csv$/);
  expect(csv.content.replace('﻿', '').split('\r\n')[0]).toBe(
    'url,title,description,note,tags,collections,status,read_state,pinned,source,created_at,updated_at',
  );

  const md = await download(page, 'Download Markdown');
  expect(md.name).toMatch(/\.md$/);
  expect(md.content).toContain('## Import Work / Daily Tools');

  const section = page.getByRole('region', { name: 'Export', exact: true });
  await expect(section.getByRole('link', { name: 'Download ZIP' })).toHaveAttribute(
    'href',
    '/api/export?format=obsidian',
  );
});

test('the HTML export can use the cockpit structure', async ({ page }) => {
  const section = page.getByRole('region', { name: 'Export', exact: true });
  await section.getByLabel('Cockpit (tabs → groups)').check();
  await expect(section.getByRole('link', { name: 'Download HTML' })).toHaveAttribute(
    'href',
    '/api/export?format=html&structure=cockpit',
  );
});

test('a downloaded JSON export can be imported again', async ({ page }) => {
  const json = await download(page, 'Download JSON');
  const section = page.getByRole('region', { name: 'Import', exact: true });
  await section.getByLabel('File with your bookmarks (HTML, CSV, JSON or ZIP)').setInputFiles({
    name: json.name,
    mimeType: 'application/json',
    buffer: Buffer.from(json.content),
  });
  await section.getByRole('button', { name: 'Import', exact: true }).click();
  // Same account: everything is already there, only the structure is merged.
  await expect(section.getByRole('status')).toContainText('Import finished');
  await expect(section.getByRole('status')).toContainText('already saved – skipped');
});

test('the settings page with import and export is accessible', async ({ page }) => {
  await expect(page.getByRole('region', { name: 'Export', exact: true })).toBeVisible();
  await expectNoA11yViolations(page);
});
