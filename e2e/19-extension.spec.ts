import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type BrowserContext } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

/** Built by `pnpm --filter @hort/extension build:e2e` (part of `pnpm test:e2e`). */
const EXTENSION_DIR = realpathSync(
  resolve(import.meta.dirname, '../apps/extension/.output/e2e/chrome-mv3'),
);

/** Chrome derives an unpacked extension's id from its path: sha256, first 32 hex digits as a–p. */
const extensionId = createHash('sha256')
  .update(EXTENSION_DIR)
  .digest('hex')
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)));

let context: BrowserContext;

test.beforeAll(async () => {
  // Extensions need the full Chromium (the headless shell cannot load them).
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
  });
});

test.afterAll(async () => {
  await context.close();
});

test('extension connects with a token and saves the current page', async ({
  page,
  request,
  baseURL,
}) => {
  await ensureAdmin(request);
  await login(page);
  const created = await page.request.post('/api/tokens', { data: { name: 'E2E extension' } });
  const { token } = (await created.json()) as { token: string };

  // Options page: connect to this server.
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByLabel('Address of your Hort').fill(baseURL ?? '');
  await options.getByLabel('API token').fill(token);
  await options.getByRole('button', { name: 'Save and test' }).click();
  await expect(options.getByText('Connected as admin@example.org.')).toBeVisible();
  await expectNoA11yViolations(options);

  // Popup, opened as a page; the "current tab" is the fixture article.
  const popup = await context.newPage();
  await popup.addInitScript((url) => {
    const tabs = (globalThis as unknown as { chrome: { tabs: { query: unknown } } }).chrome.tabs;
    tabs.query = () => Promise.resolve([{ url, title: 'Extension Target' }]);
  }, `${FIXTURE_ORIGIN}/article?extension=1`);
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByLabel('Title')).toHaveValue('Extension Target');
  await popup.getByLabel('Tags').fill('from-extension');
  await popup.getByLabel('Tags').press('Enter');
  await popup.getByLabel('Note').fill('Saved by the extension');
  await expectNoA11yViolations(popup);
  await popup.getByLabel('Note').press('Control+Enter');
  await expect(popup.getByText('Saved.')).toBeVisible();

  const lookup = await page.request.get(
    `/api/bookmarks/lookup?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/article?extension=1`)}`,
  );
  const { bookmark } = (await lookup.json()) as {
    bookmark: { title: string; tags: string[]; note: string; source: string } | null;
  };
  expect(bookmark).toMatchObject({
    title: 'Extension Target',
    tags: ['from-extension'],
    note: 'Saved by the extension',
    source: 'extension',
  });

  // Opening it again recognizes the saved page.
  const again = await context.newPage();
  await again.addInitScript((url) => {
    const tabs = (globalThis as unknown as { chrome: { tabs: { query: unknown } } }).chrome.tabs;
    tabs.query = () => Promise.resolve([{ url, title: 'Extension Target' }]);
  }, `${FIXTURE_ORIGIN}/article?extension=1`);
  await again.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(again.getByText(/Already saved on/)).toBeVisible();
  await expect(again.getByRole('button', { name: 'Update' })).toBeVisible();
});
