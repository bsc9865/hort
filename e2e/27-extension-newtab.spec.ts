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

/** The "cockpit new tab" variant, built by `build:e2e` next to the plain extension. */
const EXTENSION_DIR = realpathSync(
  resolve(import.meta.dirname, '../apps/extension/.output/e2e-newtab/chrome-mv3'),
);
const extensionId = createHash('sha256')
  .update(EXTENSION_DIR)
  .digest('hex')
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)));

let context: BrowserContext;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
  });
});

test.afterAll(async () => {
  await context.close();
});

test('the new-tab variant shows the cockpit with the quick filter', async ({
  page,
  request,
  baseURL,
}) => {
  await ensureAdmin(request);
  await login(page);
  const post = async (path: string, data: Record<string, unknown>) =>
    (await (await page.request.post(path, { data })).json()) as { id: string };
  const tab = await post('/api/dashboard/tabs', { name: 'Newtab Start' });
  const group = await post('/api/dashboard/groups', { tabId: tab.id, name: 'Newtab Group' });
  await post('/api/dashboard/items', {
    groupId: group.id,
    title: 'Newtab Article',
    url: `${FIXTURE_ORIGIN}/article?newtab=1`,
  });
  await post('/api/dashboard/items', {
    groupId: group.id,
    title: 'Newtab Recipe',
    url: `${FIXTURE_ORIGIN}/recipe?newtab=2`,
  });
  const { token } = (await (
    await page.request.post('/api/tokens', { data: { name: 'E2E new tab', scope: 'read' } })
  ).json()) as { token: string };

  // Not connected yet: the page asks for the settings.
  const newTab = await context.newPage();
  await newTab.goto(`chrome-extension://${extensionId}/newtab.html`);
  await expect(newTab.getByText(/Connect the extension to your Hort/)).toBeVisible();

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByLabel('Address of your Hort').fill(baseURL ?? '');
  await options.getByLabel('API token').fill(token);
  await options.getByRole('button', { name: 'Save and test' }).click();
  await expect(options.getByText('Connected as admin@example.org.')).toBeVisible();

  await newTab.reload();
  await expect(newTab).toHaveTitle('New tab');
  await newTab.getByRole('tab', { name: 'Newtab Start' }).click();
  const region = newTab.getByRole('region', { name: 'Newtab Group' });
  await expect(region.getByRole('link', { name: 'Newtab Article' })).toBeVisible();
  await expectNoA11yViolations(newTab);

  // F + typing filters, Enter opens the first match in this tab.
  await newTab.keyboard.press('f');
  const filter = newTab.getByRole('searchbox', { name: 'Filter links' });
  await expect(filter).toBeFocused();
  await filter.fill('recipe');
  await expect(region.getByRole('link', { name: 'Newtab Article' })).toBeHidden();
  await filter.press('Enter');
  await expect(newTab).toHaveURL(`${FIXTURE_ORIGIN}/recipe?newtab=2`);

  // Back on the new tab: the chosen cockpit tab is remembered.
  await newTab.goBack();
  await expect(newTab.getByRole('tab', { name: 'Newtab Start', selected: true })).toBeVisible();
});
