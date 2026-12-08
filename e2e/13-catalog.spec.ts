import type { Locator, Page } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

/** A tab with one group and links, created through the API. */
async function setup(page: Page, prefix: string, titles: string[]) {
  const api = page.request;
  const tab = (await (
    await api.post('/api/dashboard/tabs', { data: { name: `${prefix} Tab` } })
  ).json()) as { id: string };
  const group = (await (
    await api.post('/api/dashboard/groups', { data: { tabId: tab.id, name: `${prefix} Group` } })
  ).json()) as { id: string };
  for (const title of titles) {
    const res = await api.post('/api/dashboard/items', {
      data: { groupId: group.id, url: `${FIXTURE_ORIGIN}/article?${prefix}=${title}`, title },
    });
    expect(res.status()).toBe(201);
  }
  await page.goto(`/?tab=${tab.id}`);
  await expect(page.getByRole('tab', { name: `${prefix} Tab`, selected: true })).toBeVisible();
  return { tabId: tab.id, groupName: `${prefix} Group` };
}

const groupLinks = (page: Page, group: string) =>
  page.getByRole('region', { name: group, exact: true }).getByRole('link');

async function drag(page: Page, source: Locator, target: () => Locator) {
  const from = await source.boundingBox();
  if (!from) throw new Error('source not visible');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
  // The drop target only appears once dragging has started.
  const to = await target().boundingBox();
  if (!to) throw new Error('target not visible');
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
}

test('move to catalog from the group dialog, undo, and back to cockpit at the same place', async ({
  page,
}) => {
  const { groupName } = await setup(page, 'cat1', ['Alpha', 'Beta', 'Gamma']);
  await page.getByRole('button', { name: `Edit: group ${groupName}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit group' });
  await dialog.getByRole('button', { name: 'Move to catalog: Beta' }).click();
  await expect(page.getByText('Moved to the catalog.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(groupLinks(page, groupName)).toHaveText([/^Alpha/, /^Gamma/]);

  // Undo puts it back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(groupLinks(page, groupName)).toHaveText([/^Alpha/, /^Beta/, /^Gamma/]);

  // Catalog again, then restore from the library's catalog view.
  await page.getByRole('button', { name: `Edit: group ${groupName}` }).click();
  await dialog.getByRole('button', { name: 'Move to catalog: Gamma' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.goto('/library?view=catalog');
  await expect(page.getByRole('heading', { name: 'Catalog', level: 1 })).toBeVisible();
  const entry = page.getByRole('listitem').filter({ hasText: 'Gamma' });
  await expect(entry.getByText(`In cockpit: cat1 Tab / ${groupName}`)).toBeVisible();
  await entry.getByRole('button', { name: 'Back to cockpit: Gamma' }).click();
  await expect(page.getByText('Back in the cockpit.')).toBeVisible();
  await expect(entry).toHaveCount(0);

  await page.getByRole('link', { name: 'Cockpit', exact: true }).click();
  await page.getByRole('tab', { name: 'cat1 Tab' }).click();
  await expect(groupLinks(page, groupName)).toHaveText([/^Alpha/, /^Beta/, /^Gamma/]);
});

test('drag a link onto the catalog drop zone', async ({ page }) => {
  const { groupName } = await setup(page, 'cat2', ['Delta', 'Epsilon']);
  await drag(page, groupLinks(page, groupName).first(), () =>
    page.getByTestId('catalog-drop-zone'),
  );
  await expect(page.getByText('Moved to the catalog.')).toBeVisible();
  await expect(groupLinks(page, groupName)).toHaveText([/^Epsilon/]);
  await expect(page.getByTestId('catalog-drop-zone')).toHaveCount(0);
});

test('library and catalog views, and adding a catalog bookmark to the cockpit', async ({
  page,
}) => {
  await setup(page, 'cat3', ['Zeta']);
  const res = await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?cat3=parked`, title: 'Parked Link', status: 'catalog' },
  });
  expect(res.status()).toBe(201);

  await page.goto('/library');
  const views = page.getByRole('navigation', { name: 'Library views' });
  await expect(views.getByRole('link', { name: 'Library' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('listitem').filter({ hasText: 'Parked Link' })).toHaveCount(0);

  await views.getByRole('link', { name: 'Catalog' }).click();
  await expect(page).toHaveURL(/view=catalog/);
  await expect(views.getByRole('link', { name: 'Catalog' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(views.getByRole('link', { name: 'Library' })).not.toHaveAttribute('aria-current');
  const parked = page.getByRole('listitem').filter({ hasText: 'Parked Link' });
  await expect(parked).toBeVisible();
  await expectNoA11yViolations(page);

  await parked.getByRole('button', { name: 'Add to cockpit: Parked Link' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add to cockpit' });
  await dialog.getByLabel('Group').selectOption({ label: 'cat3 Group' });
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Added to the cockpit.')).toBeVisible();
  await expect(parked).toHaveCount(0);

  await views.getByRole('link', { name: 'Library' }).click();
  await expect(
    page
      .getByRole('listitem')
      .filter({ hasText: 'Parked Link' })
      .getByText('In cockpit: cat3 Tab / cat3 Group'),
  ).toBeVisible();

  // Search still finds catalog bookmarks and marks them.
  await page.request.patch(`/api/bookmarks/${((await res.json()) as { id: string }).id}`, {
    data: { status: 'catalog' },
  });
  await page.getByRole('searchbox', { name: 'Search bookmarks' }).fill('parked');
  await expect(
    page.getByRole('list', { name: 'Search results' }).getByText('Catalog', { exact: true }),
  ).toBeVisible();
});

test('a new group – and tab – can be created while adding to the cockpit', async ({ page }) => {
  const res = await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?cat4=new-group`, title: 'Needs A Home' },
  });
  expect(res.status()).toBe(201);
  await page.goto('/library');
  const item = page.getByRole('listitem').filter({ hasText: 'Needs A Home' });
  await item.getByRole('button', { name: 'Add to cockpit: Needs A Home' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add to cockpit' });

  await dialog.getByLabel('Group').selectOption({ label: '+ New group …' });
  await dialog.getByLabel('In tab').selectOption({ label: '+ New tab …' });
  // Both names are needed.
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog.getByLabel('Name of the new group')).toHaveAccessibleDescription(
    'This field is required.',
  );
  await dialog.getByLabel('Name of the new group').fill('Fresh Group');
  await dialog.getByLabel('Name of the new tab').fill('Fresh Tab');
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Added to the cockpit.')).toBeVisible();
  await expect(item.getByText('In cockpit: Fresh Tab / Fresh Group')).toBeVisible();
});
