import type { Locator, Page } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

interface Dashboard {
  tabs: {
    id: string;
    name: string;
    groups: {
      id: string;
      name: string;
      column: number;
      items: { bookmark: { title: string } }[];
    }[];
  }[];
}

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

/** Creates a tab with groups and links through the API; returns ids. */
async function setup(page: Page, prefix: string, layout: Record<string, string[]>, columns = 2) {
  const api = page.request;
  const tab = (await (
    await api.post('/api/dashboard/tabs', { data: { name: `${prefix} Tab`, columns } })
  ).json()) as {
    id: string;
  };
  const groups: Record<string, string> = {};
  for (const [name, links] of Object.entries(layout)) {
    const group = (await (
      await api.post('/api/dashboard/groups', { data: { tabId: tab.id, name, column: 1 } })
    ).json()) as {
      id: string;
    };
    groups[name] = group.id;
    for (const title of links) {
      const res = await api.post('/api/dashboard/items', {
        data: { groupId: group.id, url: `${FIXTURE_ORIGIN}/article?${prefix}=${title}`, title },
      });
      expect(res.status()).toBe(201);
    }
  }
  await page.goto(`/?tab=${tab.id}`);
  await expect(page.getByRole('tab', { name: `${prefix} Tab`, selected: true })).toBeVisible();
  return { tabId: tab.id, groups };
}

async function serverGroup(page: Page, groupId: string) {
  const dashboard = (await (await page.request.get('/api/dashboard')).json()) as Dashboard;
  return dashboard.tabs.flatMap((t) => t.groups).find((g) => g.id === groupId);
}

const titlesIn = async (page: Page, groupId: string) =>
  (await serverGroup(page, groupId))?.items.map((i) => i.bookmark.title);

/** Real pointer drag: press, move past the activation distance in steps, release. */
async function drag(page: Page, source: Locator, target: Locator, offsetY = 0) {
  // Tabs scroll sideways when there are many: bring both ends of the drag into view.
  await target.scrollIntoViewIfNeeded();
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error('element not visible');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 + offsetY, { steps: 15 });
  await page.mouse.up();
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const link = (page: Page, group: string, title: string) =>
  region(page, group).getByRole('link', { name: new RegExp(`^${title}`) });

test.describe('drag and drop', () => {
  test('reorder links within a group', async ({ page }) => {
    const { groups } = await setup(page, 'dnd1', { 'Order G': ['Alpha', 'Beta', 'Gamma'] });
    await drag(page, link(page, 'Order G', 'Gamma'), link(page, 'Order G', 'Alpha'), -4);
    await expect
      .poll(() => titlesIn(page, groups['Order G'] ?? ''))
      .toEqual(['Gamma', 'Alpha', 'Beta']);
  });

  test('move a link into another (empty) group', async ({ page }) => {
    const { groups } = await setup(page, 'dnd2', {
      'Source G': ['Mover', 'Stayer'],
      'Target G': [],
    });
    await drag(
      page,
      link(page, 'Source G', 'Mover'),
      region(page, 'Target G').getByText('No links yet.'),
    );
    await expect.poll(() => titlesIn(page, groups['Target G'] ?? '')).toEqual(['Mover']);
    expect(await titlesIn(page, groups['Source G'] ?? '')).toEqual(['Stayer']);
    await expect(link(page, 'Target G', 'Mover')).toBeVisible();
  });

  test('drop a link on another tab', async ({ page }, testInfo) => {
    // A retry must not find the tab of the failed attempt.
    const name = `dnd3b${String(testInfo.retry)}`;
    const other = await setup(page, name, { 'Other First': [] });
    const { groups } = await setup(page, 'dnd3a', { 'Home G': ['Traveller'] });
    await drag(
      page,
      link(page, 'Home G', 'Traveller'),
      page.getByRole('tab', { name: `${name} Tab` }),
    );
    await expect
      .poll(() => titlesIn(page, other.groups['Other First'] ?? ''))
      .toEqual(['Traveller']);
    expect(await titlesIn(page, groups['Home G'] ?? '')).toEqual([]);
  });

  test('move a group to another column', async ({ page }) => {
    const { tabId, groups } = await setup(page, 'dnd4', { 'Left A': ['x'], 'Left B': ['y'] });
    const panel = page.getByRole('tabpanel', { name: 'dnd4 Tab' });
    const secondColumn = panel.locator(':scope > div > div').nth(1);
    await drag(page, region(page, 'Left B').getByRole('heading'), secondColumn);
    await expect
      .poll(async () => (await serverGroup(page, groups['Left B'] ?? ''))?.column)
      .toBe(2);
    expect(tabId).toBeTruthy();
  });

  test('reorder tabs', async ({ page }) => {
    await setup(page, 'dnd5b', { G: [] });
    await setup(page, 'dnd5a', { G: [] });
    const tabs = page.getByRole('tab');
    const order = async () =>
      (await tabs.allTextContents()).filter((name) => name.startsWith('dnd5'));
    expect(await order()).toEqual(['dnd5b Tab', 'dnd5a Tab']);
    await drag(
      page,
      page.getByRole('tab', { name: 'dnd5a Tab' }),
      page.getByRole('tab', { name: 'dnd5b Tab' }),
    );
    await expect.poll(order).toEqual(['dnd5a Tab', 'dnd5b Tab']);
    await page.reload();
    await expect.poll(order).toEqual(['dnd5a Tab', 'dnd5b Tab']);
  });

  test('a plain click still opens the link', async ({ page, context }) => {
    await setup(page, 'dnd6', { 'Click G': ['Clickable'] });
    const popup = context.waitForEvent('page');
    await link(page, 'Click G', 'Clickable').click();
    expect((await popup).url()).toContain('/article?dnd6=Clickable');
  });
});

test.describe('keyboard alternatives in the dialogs', () => {
  test('move links up/down and into another group', async ({ page }) => {
    const { groups } = await setup(page, 'kb1', {
      'Keys G': ['One', 'Two', 'Three'],
      'Dest G': [],
    });
    await page.getByRole('button', { name: 'Edit: group Keys G' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit group' });

    await dialog.getByRole('button', { name: 'Move Three up' }).click();
    await expect
      .poll(() => titlesIn(page, groups['Keys G'] ?? ''))
      .toEqual(['One', 'Three', 'Two']);
    await expect(dialog.getByRole('button', { name: 'Move One up' })).toBeDisabled();

    await dialog.getByLabel('Move One to another group').selectOption({ label: 'Dest G' });
    await dialog.getByRole('button', { name: 'Move', exact: true }).first().click();
    await expect.poll(() => titlesIn(page, groups['Dest G'] ?? '')).toEqual(['One']);
    await expect(page.getByText('Moved.')).toBeVisible();
  });

  test('alphabetical sorting', async ({ page }) => {
    await setup(page, 'kb2', { 'Sort G': ['zulu', 'Alpha', 'mike'] });
    await page.getByRole('button', { name: 'Edit: group Sort G' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit group' });
    await dialog.getByLabel('Alphabetical (A–Z)').check();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(region(page, 'Sort G').getByRole('link')).toHaveText([/^Alpha/, /^mike/, /^zulu/]);
  });

  test('move a group within its column and change the tab position', async ({ page }) => {
    const { tabId } = await setup(page, 'kb3', { 'Top G': [], 'Bottom G': [] });
    await page.getByRole('button', { name: 'Edit: group Bottom G' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit group' });
    await dialog.getByRole('button', { name: /Move group up/ }).click();
    await expect(dialog.getByRole('button', { name: /Move group up/ })).toBeDisabled();
    await page.keyboard.press('Escape');
    const panel = page.getByRole('tabpanel', { name: 'kb3 Tab' });
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText(['Bottom G', 'Top G']);

    await page.getByRole('button', { name: 'Edit tab: kb3 Tab' }).click();
    const tabDialog = page.getByRole('dialog', { name: 'Edit tab' });
    await tabDialog.getByLabel('Position').selectOption('0');
    await tabDialog.getByRole('button', { name: 'Save' }).click();
    await expect(tabDialog).toBeHidden();
    await expect(page.getByRole('tab').first()).toHaveText('kb3 Tab');
    expect(tabId).toBeTruthy();
  });

  test('the extended group dialog is accessible', async ({ page }) => {
    await setup(page, 'kb4', { 'Axe G': ['Link One', 'Link Two'] });
    await page.getByRole('button', { name: 'Edit: group Axe G' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit group' })).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
