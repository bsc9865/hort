import type { Page } from '@playwright/test';
import { FIXTURE_ORIGIN, ensureAdmin, expect, login, resetViews, test } from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await resetViews(page.request);
});

/** The open menu lies inside the window and is not clipped: its left and right edges are its own. */
async function expectMenuVisible(page: Page) {
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  const hits = await menu.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    return [rect.left + 6, rect.right - 6].map((x) =>
      element.contains(document.elementFromPoint(x, y)),
    );
  });
  expect(hits).toEqual([true, true]);
}

test('the "…" menu of a card or moodboard tile is not cut off', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const collection = (await (
    await page.request.post('/api/collections', { data: { name: 'Menu in cards' } })
  ).json()) as { id: string };
  for (const name of ['Card Menu One', 'Card Menu Two', 'Card Menu Three']) {
    await page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/article?menu=${name.split(' ').at(-1) ?? ''}`,
        title: name,
        collectionIds: [collection.id],
      },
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
    await expectMenuVisible(page);
    await page.getByRole('menu').getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});
