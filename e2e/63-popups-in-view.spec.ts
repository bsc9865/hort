import type { Locator, Page } from '@playwright/test';
import { FIXTURE_ORIGIN, ensureAdmin, expect, login, resetViews, test } from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await resetViews(page.request);
});

/**
 * The popup lies inside the window and nothing covers it: each corner (inside the rounding)
 * hits the popup itself.
 */
async function expectUnclipped(popup: Locator) {
  await expect(popup).toBeVisible();
  const corners = await popup.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const points: [number, number][] = [
      [rect.left + 14, rect.top + 14],
      [rect.right - 14, rect.top + 14],
      [rect.left + 14, rect.bottom - 14],
      [rect.right - 14, rect.bottom - 14],
    ];
    return points.map(([x, y]) => element.contains(document.elementFromPoint(x, y)));
  });
  expect(corners).toEqual([true, true, true, true]);
}

async function post(page: Page, path: string, data: Record<string, unknown>) {
  return (await (await page.request.post(path, { data })).json()) as { id: string };
}

test('the "…" menu of a card or moodboard tile is not cut off', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const collection = await post(page, '/api/collections', { name: 'Menu in cards' });
  for (const name of ['Card Menu One', 'Card Menu Two', 'Card Menu Three']) {
    await post(page, '/api/bookmarks', {
      url: `${FIXTURE_ORIGIN}/article?menu=${name.split(' ').at(-1) ?? ''}`,
      title: name,
      collectionIds: [collection.id],
    });
  }
  await page.goto(`/library?collection=${collection.id}`);
  const layouts = page.getByRole('group', { name: 'Layout' });
  for (const layout of ['Cards', 'Moodboard']) {
    await layouts.getByRole('button', { name: layout }).click();
    const list = page.getByRole('list', { name: 'Bookmarks' });
    // The newest comes first: "Three" sits in the leftmost column.
    const item = list.getByRole('listitem').filter({ hasText: 'Card Menu Three' });
    await item.hover();
    await item.getByRole('button', { name: /More actions/ }).click();
    await expectUnclipped(page.getByRole('menu'));
    await page.getByRole('menu').getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('menus, panels and suggestions stay inside a small window', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 620 });
  const collection = await post(page, '/api/collections', { name: 'Small window' });
  for (const letter of 'ABCDEFGH')
    await post(page, '/api/collections', { name: `Small ${letter}` });
  await post(page, '/api/bookmarks', {
    url: `${FIXTURE_ORIGIN}/article?small=1`,
    title: 'Small window item',
    collectionIds: [collection.id],
  });

  // The Tools menu is taller than the room below its button: it scrolls instead.
  await page.goto(`/library?collection=${collection.id}`);
  const list = page.getByRole('list', { name: 'Bookmarks' });
  await expect(list.getByRole('listitem').first()).toBeVisible();
  await page.getByRole('button', { name: /^Tools/ }).click();
  await expectUnclipped(page.getByRole('menu'));
  await page.keyboard.press('Escape');

  // Collection suggestions low in the edit dialog.
  const item = list.getByRole('listitem').filter({ hasText: 'Small window item' });
  await item.hover();
  await item.getByRole('button', { name: /^More actions: / }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  const field = dialog.getByRole('combobox', { name: 'Collections' });
  await field.scrollIntoViewIfNeeded();
  await field.fill('Sm');
  await expectUnclipped(dialog.getByRole('listbox'));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The cockpit's "All tabs" list with many tabs.
  const tab = await post(page, '/api/dashboard/tabs', { name: 'Small tab 1' });
  for (let i = 2; i <= 12; i++)
    await post(page, '/api/dashboard/tabs', { name: `Small tab ${String(i)}` });
  await page.goto(`/?tab=${tab.id}`);
  const allTabs = page.getByRole('button', { name: /^All tabs \(\d+\)/ });
  await allTabs.click();
  await expectUnclipped(
    page.locator(`[id="${(await allTabs.getAttribute('aria-controls')) ?? ''}"]`),
  );
});

test('the reader display panel stays inside a phone screen', async ({ page }) => {
  test.setTimeout(150_000);
  const bookmark = await post(page, '/api/bookmarks', { url: `${FIXTURE_ORIGIN}/long-read` });
  await page.request.post(`/api/bookmarks/${bookmark.id}/archive`);
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get(`/api/bookmarks/${bookmark.id}/snapshots`)).json()) as {
            archive: { state: string } | null;
          }
        ).archive?.state,
      { timeout: 90_000 },
    )
    .toBe('done');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/read/${bookmark.id}`);
  await expect(page.getByRole('heading', { name: 'The Long Read', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await expectUnclipped(page.getByRole('group', { name: /display/i }));
});
